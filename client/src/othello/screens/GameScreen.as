package othello.screens {
    import flash.display.Shape;
    import flash.display.Sprite;
    import flash.events.Event;
    import flash.text.TextField;
    import flash.utils.getTimer;
    import flash.utils.setTimeout;

    import othello.game.BoardView;
    import othello.game.PlayerPanel;
    import othello.ui.Button;
    import othello.ui.Theme;

    /** 대기방 + 대국 화면. 서버 메시지를 받아 그대로 그린다(규칙 판정은 서버가 한다). */
    public class GameScreen extends Screen {
        private static const BOARD_SIZE:Number = 640;
        private static const BAR_Y:Number = 262;
        /** 상대 없이 이만큼 기다리면 AI 대전을 제안한다 */
        private static const AI_OFFER_MS:int = 15000;

        private var titleTf:TextField;
        private var oppPanel:PlayerPanel;
        private var myPanel:PlayerPanel;
        private var timerBar:Shape = new Shape();
        private var timerTf:TextField;
        private var board:BoardView;
        private var statusTf:TextField;
        private var resignBtn:Button;

        private var overlay:Sprite = new Sprite();
        private var resultTf:TextField;
        private var resultSubTf:TextField;
        private var overlayNoteTf:TextField;
        private var rematchBtn:Button;

        private var myColor:int = 0;
        private var oppName:String = "";
        private var turn:int = 0;
        private var playing:Boolean = false;
        private var latestBoard:Array;
        private var savedLegal:Array = [];

        private var timeLimit:int = 30000;
        private var timeLeft:int = 0;
        private var stampAt:int = 0;
        private var clockRunning:Boolean = false;

        private var oppPresent:Boolean = false;
        private var oppDisconnected:Boolean = false;
        private var oppGraceEnd:int = 0;

        private var waitingSince:int = 0;
        private var aiOffered:Boolean = false;

        private var flashText:String = null;
        private var flashUntil:int = 0;

        /** 이번 판에서 둔 수(양쪽 합) */
        public var moveCount:int = 0;

        public function GameScreen(app:Main, room:Object) {
            super(app);

            titleTf = Theme.text(room.title, 34, Theme.TEXT, true, 480);
            titleTf.x = 40;
            titleTf.y = 44;
            addChild(titleTf);
            var leaveBtn:Button = new Button("나가기", 150, 72, leave, 0x3E7D62, Theme.TEXT);
            leaveBtn.x = 530;
            leaveBtn.y = 30;
            addChild(leaveBtn);

            oppPanel = new PlayerPanel(640);
            oppPanel.x = 40;
            oppPanel.y = 122;
            addChild(oppPanel);

            addChild(timerBar);
            timerTf = Theme.text("", 24, Theme.SUB, true, 120, "right");
            timerTf.x = 560;
            timerTf.y = BAR_Y - 2;
            addChild(timerTf);

            board = new BoardView(BOARD_SIZE);
            board.x = (Theme.W - BOARD_SIZE) / 2;
            board.y = 318;
            board.onCellTap = onCellTap;
            addChild(board);

            statusTf = Theme.text("", 30, Theme.TEXT, true, 640, "center");
            statusTf.x = 40;
            statusTf.y = 984;
            addChild(statusTf);

            myPanel = new PlayerPanel(640);
            myPanel.x = 40;
            myPanel.y = 1040;
            addChild(myPanel);

            resignBtn = new Button("기권", 240, 76, resign, Theme.DANGER, Theme.TEXT);
            resignBtn.x = (Theme.W - 240) / 2;
            resignBtn.y = 1182;
            addChild(resignBtn);

            buildOverlay();
            addEventListener(Event.ENTER_FRAME, onFrame);
        }

        private function buildOverlay():void {
            overlay.graphics.beginFill(0x000000, 0.55);
            overlay.graphics.drawRect(0, 0, Theme.W, Theme.H);
            overlay.graphics.endFill();
            var px:Number = 80;
            var py:Number = 380;
            var pw:Number = 560;
            overlay.graphics.lineStyle(3, Theme.PANEL_LINE);
            overlay.graphics.beginFill(Theme.PANEL);
            overlay.graphics.drawRoundRect(px, py, pw, 580, 36, 36);
            overlay.graphics.endFill();

            resultTf = Theme.text("", 84, Theme.ACCENT, true, pw, "center");
            resultTf.x = px;
            resultTf.y = py + 40;
            overlay.addChild(resultTf);
            resultSubTf = Theme.text("", 32, Theme.TEXT, false, pw, "center");
            resultSubTf.x = px;
            resultSubTf.y = py + 160;
            overlay.addChild(resultSubTf);
            overlayNoteTf = Theme.text("", 26, Theme.ACCENT, false, pw - 40, "center");
            overlayNoteTf.x = px + 20;
            overlayNoteTf.y = py + 270;
            overlay.addChild(overlayNoteTf);

            rematchBtn = new Button("재대국", pw - 80, 96, function ():void {
                app.send({ type: "rematch" });
            });
            rematchBtn.x = px + 40;
            rematchBtn.y = py + 330;
            overlay.addChild(rematchBtn);
            var lobbyBtn:Button = new Button("로비로", pw - 80, 96, function ():void {
                app.send({ type: "room_leave" });
            }, 0x3E7D62, Theme.TEXT);
            lobbyBtn.x = px + 40;
            lobbyBtn.y = py + 446;
            overlay.addChild(lobbyBtn);

            overlay.visible = false;
            addChild(overlay);
        }

        // ---------- 서버 메시지 ----------

        public function showWaiting(room:Object):void {
            titleTf.text = room.title;
            playing = false;
            myColor = 0;
            oppPresent = false;
            oppDisconnected = false;
            clockRunning = false;
            timeLeft = 0;
            board.setBoard(BoardView.initialBoard());
            board.setLegal([], 1);
            board.setLastMove(null);
            board.interactive = false;
            myPanel.setPlayer(app.myName + " (나)", 0);
            myPanel.clearScore();
            myPanel.setNote("");
            myPanel.setActive(false);
            oppPanel.setPlayer("상대를 기다리는 중...", 0);
            oppPanel.clearScore();
            oppPanel.setNote("");
            oppPanel.setActive(false);
            resignBtn.enabled = false;
            overlay.visible = false;
            waitingSince = getTimer();
            aiOffered = false;
            for each (var p:Object in room.players) {
                if (p.id != app.playerId) playerJoined(p);
            }
        }

        public function playerJoined(p:Object):void {
            oppPresent = true;
            oppName = p.name;
            oppPanel.setPlayer(p.name, 0);
            oppPanel.setNote("");
        }

        public function startGame(msg:Object):void {
            var players:Object = msg.players;
            myColor = msg.yourColor;
            var me:Object = myColor == 1 ? players.black : players.white;
            var opp:Object = myColor == 1 ? players.white : players.black;
            oppName = opp ? opp.name : "상대";
            myPanel.setPlayer(me.name + " (나)", myColor);
            myPanel.setNote(myColor == 1 ? "흑 · 선공" : "백 · 후공");
            oppPanel.setPlayer(oppName, 3 - myColor);
            oppIsAi = opp != null && opp.ai == true;
            oppLevel = oppIsAi ? Main.levelLabel(opp.level) : "";
            oppPanel.setNote(oppNote());
            timeLimit = msg.timeLimit;
            playing = true;
            oppPresent = opp != null;
            oppDisconnected = false;
            moveCount = 0;
            overlay.visible = false;
            resignBtn.enabled = true;
            rematchBtn.text = "재대국";
            rematchBtn.enabled = true;
            board.setBoard(msg.board);
            applyState(msg);
            flash(myColor == 1 ? "대국 시작! 당신이 흑(선공)입니다" : "대국 시작! 당신은 백(후공)입니다", 2500);
        }

        /** 재접속 후 reconnect_ok 의 game/room 으로 화면 복원 */
        public function restore(game:Object, room:Object):void {
            titleTf.text = room.title;
            startGame(game);
            oppPresent = room.players.length >= 2;
            for each (var p:Object in room.players) {
                if (p.id != app.playerId && !p.connected) {
                    oppDisconnected = true;
                    oppGraceEnd = getTimer() + 30000; // 정확한 남은 유예시간은 서버만 안다
                    oppPanel.setNote("연결 끊김 · 재접속 대기 중", Theme.DANGER);
                }
            }
            if (game.result) showResult(game.result, false);
        }

        public function applyMove(msg:Object):void {
            moveCount++;
            board.applyMove(msg.x, msg.y, msg.color, msg.flips);
            applyState(msg);
            // 애니메이션이 끝난 뒤 서버 판과 어긋난 칸이 있으면 바로잡는다
            setTimeout(function ():void {
                if (latestBoard) board.syncBoard(latestBoard);
            }, 1000);
            if (msg.passed) {
                flash(msg.passed == myColor ? "둘 곳이 없어 차례를 넘깁니다"
                        : oppName + "님이 둘 곳이 없어 다시 당신 차례입니다", 3000);
            }
        }

        private function applyState(s:Object):void {
            latestBoard = s.board;
            turn = s.turn;
            var sc:Object = s.score;
            myPanel.setScore(myColor == 1 ? sc.black : sc.white);
            oppPanel.setScore(myColor == 1 ? sc.white : sc.black);
            savedLegal = s.legalMoves || [];
            board.setLegal(savedLegal, myColor);
            board.interactive = playing && savedLegal.length > 0;
            board.setLastMove(s.lastMove);
            timeLeft = s.turnTimeLeft;
            stampAt = getTimer();
            clockRunning = s.clockRunning;
            myPanel.setActive(playing && turn == myColor);
            oppPanel.setActive(playing && turn != 0 && turn != myColor);
        }

        /** 서버가 착수를 거부했을 때 다시 둘 수 있게 */
        public function moveRejected():void {
            if (!playing) return;
            board.setLegal(savedLegal, myColor);
            board.interactive = savedLegal.length > 0;
        }

        public function showResult(r:Object, delayed:Boolean = true):void {
            playing = false;
            flashText = null;
            clockRunning = false;
            board.interactive = false;
            board.setLegal([], myColor);
            myPanel.setActive(false);
            oppPanel.setActive(false);
            resignBtn.enabled = false;

            var win:Boolean = r.winner == myColor;
            if (r.winner == 0) {
                resultTf.text = "무승부";
                resultTf.textColor = Theme.TEXT;
            } else {
                resultTf.text = win ? "승리!" : "패배";
                resultTf.textColor = win ? Theme.ACCENT : Theme.DANGER;
            }
            var reason:String = "";
            if (r.reason == "resign") reason = win ? oppName + "님이 기권했습니다" : "기권했습니다";
            else if (r.reason == "timeout") reason = win ? oppName + "님 시간 초과" : "시간 초과";
            else if (r.reason == "disconnect") reason = win ? oppName + "님 연결 끊김" : "연결이 끊겨 패배했습니다";
            resultSubTf.text = "흑 " + r.score.black + " : " + r.score.white + " 백" + (reason ? "\n" + reason : "");
            overlayNoteTf.text = "";
            rematchBtn.text = "재대국";
            rematchBtn.enabled = oppPresent;

            // 마지막 수의 뒤집기 애니메이션을 보여준 뒤 결과창을 띄운다
            overlay.visible = true;
            overlay.alpha = delayed ? 0 : 1;
            if (delayed) {
                setTimeout(function ():void {
                    overlay.alpha = 1;
                }, 900);
            }
        }

        public function rematchRequested(p:Object):void {
            if (p.id == app.playerId) {
                rematchBtn.enabled = false;
                rematchBtn.text = "상대의 수락을 기다리는 중";
            } else {
                overlayNoteTf.text = oppName + "님이 재대국을 원합니다";
            }
        }

        public function playerLeft(msg:Object):void {
            oppPresent = false;
            oppDisconnected = false;
            oppPanel.setActive(false);
            oppPanel.setNote("나갔습니다", Theme.DANGER);
            if (overlay.visible) {
                overlayNoteTf.text = msg.player.name + "님이 나갔습니다.\n다른 사람이 들어오면 새 대국이 시작됩니다.";
                rematchBtn.enabled = false;
                rematchBtn.text = "재대국";
            }
        }

        public function opponentDisconnected(msg:Object):void {
            oppDisconnected = true;
            oppGraceEnd = getTimer() + int(msg.reconnectTimeLimit);
            timeLeft = currentLeft();
            stampAt = getTimer();
            clockRunning = false;
            oppPanel.setNote("연결 끊김 · 재접속 대기 중", Theme.DANGER);
        }

        public function opponentReconnected(msg:Object):void {
            oppDisconnected = false;
            timeLeft = msg.turnTimeLeft;
            stampAt = getTimer();
            clockRunning = msg.clockRunning;
            oppPanel.setNote(oppNote());
            flash(oppName + "님이 다시 접속했습니다", 2000);
        }

        private var oppIsAi:Boolean = false;
        private var oppLevel:String = "";

        private function oppNote():String {
            return (myColor == 1 ? "백 · 후공" : "흑 · 선공") + (oppIsAi ? " · AI " + oppLevel : "");
        }

        // ---------- 입력 ----------

        private function onCellTap(x:int, y:int):void {
            // 응답이 올 때까지 두 번 누르지 않게 막는다
            board.interactive = false;
            board.setLegal([], myColor);
            app.send({ type: "move", x: x, y: y });
        }

        private function leave():void {
            if (playing) {
                app.confirm("대국 중에 나가면 패배로 처리됩니다.\n나갈까요?", function ():void {
                    app.send({ type: "room_leave" });
                });
            } else {
                app.send({ type: "room_leave" });
            }
        }

        private function resign():void {
            app.confirm("기권할까요?", function ():void {
                app.send({ type: "resign" });
            });
        }

        /** 자동 테스트용: 둘 수 있으면 무작위로 둔다 */
        public function get canMove():Boolean {
            return board.interactive && board.legalMoves.length > 0;
        }

        public function botTap():void {
            var moves:Array = board.legalMoves;
            if (!canMove) return;
            var m:Array = moves[int(Math.random() * moves.length)];
            board.tap(m[0], m[1]);
        }

        // ---------- 표시 ----------

        private function flash(text:String, ms:int):void {
            flashText = text;
            flashUntil = getTimer() + ms;
        }

        private function currentLeft():int {
            if (!clockRunning) return timeLeft;
            return Math.max(0, timeLeft - (getTimer() - stampAt));
        }

        private function onFrame(e:Event):void {
            var now:int = getTimer();
            var left:int = currentLeft();
            var myTurn:Boolean = turn == myColor;

            var g:* = timerBar.graphics;
            g.clear();
            g.beginFill(Theme.PANEL);
            g.drawRoundRect(40, BAR_Y + 8, 500, 14, 14, 14);
            g.endFill();
            if (playing && timeLimit > 0) {
                var color:uint = myTurn ? (left < 5000 ? Theme.DANGER : Theme.ACCENT) : Theme.SUB;
                g.beginFill(color);
                g.drawRoundRect(40, BAR_Y + 8, Math.max(14, 500 * left / timeLimit), 14, 14, 14);
                g.endFill();
                setText(timerTf, Math.ceil(left / 1000) + "초");
            } else {
                setText(timerTf, "");
            }

            // 상대 없이 오래 기다리면 AI 대전을 제안한다(한 번만)
            var waitingAlone:Boolean = !playing && myColor == 0 && !oppPresent;
            if (waitingAlone && !aiOffered && now - waitingSince >= AI_OFFER_MS) {
                aiOffered = true;
                app.chooseAiLevel("현재 대전상대가 없습니다.\nAI와 한판 하시겠습니까?", "계속 기다리기");
            }

            var status:String;
            if (flashText && now < flashUntil) status = flashText;
            else if (waitingAlone) status = "상대를 기다리는 중... (" + int((now - waitingSince) / 1000) + "초)";
            else if (!playing) status = myColor == 0 ? "곧 시작합니다" : "";
            else if (oppDisconnected) status = oppName + "님 재접속 대기 중 (" + Math.max(0, Math.ceil((oppGraceEnd - now) / 1000)) + "초)";
            else if (myTurn) status = "당신 차례입니다";
            else status = oppName + "님 차례입니다";
            setText(statusTf, status);
            statusTf.textColor = playing && myTurn && !oppDisconnected ? Theme.ACCENT : Theme.TEXT;
        }

        private static function setText(tf:TextField, s:String):void {
            if (tf.text != s) tf.text = s;
        }

        override public function dispose():void {
            removeEventListener(Event.ENTER_FRAME, onFrame);
        }
    }
}
