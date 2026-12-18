package {
    import flash.desktop.NativeApplication;
    import flash.display.BitmapData;
    import flash.display.PNGEncoderOptions;
    import flash.display.Sprite;
    import flash.display.StageAlign;
    import flash.display.StageScaleMode;
    import flash.events.Event;
    import flash.events.IOErrorEvent;
    import flash.events.InvokeEvent;
    import flash.events.SecurityErrorEvent;
    import flash.filesystem.File;
    import flash.filesystem.FileMode;
    import flash.filesystem.FileStream;
    import flash.net.SharedObject;
    import flash.text.TextField;
    import flash.utils.ByteArray;
    import flash.utils.clearTimeout;
    import flash.utils.setTimeout;

    import othello.net.OthelloClient;
    import othello.net.OthelloMessageEvent;
    import othello.screens.GameScreen;
    import othello.screens.LobbyScreen;
    import othello.screens.LoginScreen;
    import othello.screens.Screen;
    import othello.ui.Button;
    import othello.ui.Theme;

    /**
     * 앱 진입점이자 화면 전환/서버 메시지 분배 담당.
     * 화면은 720x1280 기준으로 만들고, 실제 화면 크기에 맞춰 비율을 유지한 채 확대/축소한다.
     *
     * 자동 테스트(봇) 모드: adl 실행 시 인자로
     *   -- --bot 이름 [--host 117.52.74.208] [--port 9000] --shot D:\out.png
     * 를 주면 자동으로 접속 → 빠른 대전 → 무작위로 둔 뒤, 화면을 PNG로 저장하고 종료한다.
     */
    [SWF(width="720", height="1280", frameRate="60", backgroundColor="#12261E")]
    public class Main extends Sprite {
        /** 기본 접속 서버(Basic 서버). 로그인 화면에서 바꿀 수 있다. */
        /** 개발용 빌드(-Release 없이)면 true. 릴리스에서는 서버 주소를 고칠 수 없다. */
        public static const DEV:Boolean = CONFIG::DEV;

        public static const DEFAULT_SERVER:String = "basic-games.com:9443";
        /** 예전 버전 기본값(평문). 저장된 값이 이것이면 새 기본값(TLS)으로 바꾼다. */
        private static const OLD_SERVERS:Array = ["117.52.74.208:9000"];

        private static const ERRORS:Object = {
            BAD_NAME: "닉네임을 입력하세요",
            ROOM_FULL: "방이 가득 찼습니다",
            NO_ROOM: "없어진 방입니다",
            ALREADY_IN_ROOM: "이미 방에 있습니다",
            NOT_YOUR_TURN: "상대 차례입니다",
            ILLEGAL_MOVE: "둘 수 없는 자리입니다",
            OCCUPIED: "이미 돌이 있는 자리입니다",
            NO_OPPONENT: "상대가 없습니다",
            CANNOT_ADD_AI: "지금은 AI와 대전할 수 없습니다"
        };

        public var client:OthelloClient = new OthelloClient();
        public var myName:String = "";
        public var playerId:int = 0;

        private var loggedIn:Boolean = false;
        private var view:Sprite = new Sprite();
        private var screenLayer:Sprite = new Sprite();
        private var modalLayer:Sprite = new Sprite();
        private var screen:Screen;
        private var busy:Sprite;
        private var dialog:Sprite;
        private var toastBox:Sprite;
        private var toastTimer:uint;
        private var prefs:SharedObject;

        // 자동 테스트(봇) 모드
        private var bot:Boolean = false;
        private var botShot:String = null;
        private var botMidShotDone:Boolean = false;
        private var botDropAt:int = 0; // 이 수만큼 진행되면 연결을 한 번 끊어 재접속을 시험한다
        private var botDropped:Boolean = false;
        private var botLevel:String = null;
        private var botMode:String = "quick"; // quick | ai | wait(방을 만들고 AI 제안을 기다림)

        public function Main() {
            if (stage) init();
            else addEventListener(Event.ADDED_TO_STAGE, init);
        }

        private function init(e:Event = null):void {
            removeEventListener(Event.ADDED_TO_STAGE, init);
            stage.scaleMode = StageScaleMode.NO_SCALE;
            stage.align = StageAlign.TOP_LEFT;
            view.addChild(screenLayer);
            view.addChild(modalLayer);
            addChild(view);
            stage.addEventListener(Event.RESIZE, layout);
            layout();

            prefs = SharedObject.getLocal("othello");
            client.addEventListener(OthelloClient.MESSAGE, onMessage);
            client.addEventListener(Event.CONNECT, onConnect);
            client.addEventListener(Event.CLOSE, onClosed);
            client.addEventListener(IOErrorEvent.IO_ERROR, onConnectError);
            client.addEventListener(SecurityErrorEvent.SECURITY_ERROR, onConnectError);
            client.addEventListener(OthelloClient.RECONNECTING, onReconnecting);
            client.addEventListener(OthelloClient.RECONNECT_FAILED, onReconnectFailed);
            NativeApplication.nativeApplication.addEventListener(InvokeEvent.INVOKE, onInvoke);

            showLogin("");
        }

        private function layout(e:Event = null):void {
            var sw:Number = stage.stageWidth;
            var sh:Number = stage.stageHeight;
            var s:Number = Math.min(sw / Theme.W, sh / Theme.H);
            view.scaleX = view.scaleY = s;
            view.x = Math.round((sw - Theme.W * s) / 2);
            view.y = Math.round((sh - Theme.H * s) / 2);
            graphics.clear();
            graphics.beginFill(Theme.BG);
            graphics.drawRect(0, 0, sw, sh);
            graphics.endFill();
        }

        // ---------- 화면 ----------

        private function setScreen(s:Screen):void {
            closeDialog();
            if (screen) {
                screen.dispose();
                screenLayer.removeChild(screen);
            }
            screen = s;
            screenLayer.addChild(s);
        }

        private function showLogin(status:String):void {
            var saved:String = DEV ? prefs.data.server : null;
            if (!saved || OLD_SERVERS.indexOf(saved) >= 0) saved = DEFAULT_SERVER;
            setScreen(new LoginScreen(this, prefs.data.name || "", saved, status));
        }

        private function showLobby():void {
            setScreen(new LobbyScreen(this));
        }

        private function showGame(room:Object):GameScreen {
            var g:GameScreen = new GameScreen(this, room);
            setScreen(g);
            return g;
        }

        private function get game():GameScreen {
            return screen as GameScreen;
        }

        // ---------- 연결 ----------

        public function connect(name:String, host:String, port:int):void {
            myName = name;
            if (!bot) {
                prefs.data.name = name;
                prefs.data.server = host + ":" + port;
                prefs.flush();
            }
            client.connect(host, port);
        }

        public function send(msg:Object):void {
            client.send(msg);
        }

        private function onConnect(e:Event):void {
            // 재접속이면 OthelloClient가 이미 reconnect 를 보냈다
            if (!client.isReconnecting) send({ type: "login", name: myName });
        }

        private function onConnectError(e:Event):void {
            if (!loggedIn && screen is LoginScreen)
                LoginScreen(screen).setStatus(client.secure ? "서버에 보안 연결을 할 수 없습니다" : "서버에 접속할 수 없습니다", true);
        }

        private function onClosed(e:Event):void {
            // 로그인 뒤 끊긴 경우는 OthelloClient가 알아서 재접속한다(RECONNECTING)
            if (!loggedIn && screen is LoginScreen) LoginScreen(screen).setStatus("연결이 끊어졌습니다", true);
        }

        private function onReconnecting(e:Event):void {
            showBusy("연결이 끊어졌습니다\n다시 접속하는 중...");
        }

        private function onReconnectFailed(e:Event):void {
            hideBusy();
            if (client.connected) {
                // 서버에는 붙었지만 세션이 만료됨(BAD_TOKEN) → 같은 이름으로 새로 로그인
                toast("세션이 만료되어 다시 로그인했습니다");
                send({ type: "login", name: myName });
            } else {
                loggedIn = false;
                showLogin("서버와 연결이 끊어졌습니다");
            }
        }

        // ---------- 서버 메시지 ----------

        private function onMessage(e:OthelloMessageEvent):void {
            var m:Object = e.data;
            switch (m.type) {
                case "login_ok":
                    loggedIn = true;
                    playerId = m.playerId;
                    myName = m.name;
                    hideBusy();
                    showLobby();
                    break;
                case "reconnect_ok":
                    hideBusy();
                    playerId = m.playerId;
                    toast("다시 접속했습니다");
                    if (m.room) {
                        var g:GameScreen = showGame(m.room);
                        if (m.game) g.restore(m.game, m.room);
                        else g.showWaiting(m.room);
                    } else {
                        showLobby();
                    }
                    break;
                case "room_list":
                    if (screen is LobbyScreen) LobbyScreen(screen).setRooms(m.rooms);
                    break;
                case "room_joined":
                    showGame(m).showWaiting(m);
                    break;
                case "room_left":
                    showLobby();
                    break;
                case "player_joined":
                    closeDialog(); // 기다리던 중 AI 대전 제안창이 떠 있었다면 닫는다
                    if (game) game.playerJoined(m.player);
                    break;
                case "game_start":
                    closeDialog();
                    if (game) game.startGame(m);
                    break;
                case "moved":
                    if (game) game.applyMove(m);
                    break;
                case "game_over":
                    closeDialog();
                    if (game) game.showResult(m);
                    break;
                case "rematch_requested":
                    if (game) game.rematchRequested(m.player);
                    break;
                case "player_left":
                    if (game) game.playerLeft(m);
                    break;
                case "player_disconnected":
                    if (game) game.opponentDisconnected(m);
                    break;
                case "player_reconnected":
                    if (game) game.opponentReconnected(m);
                    break;
                case "chat":
                    toast(m.from.name + ": " + m.text);
                    break;
                case "error":
                    onServerError(m);
                    break;
            }
            if (bot) botStep(m);
        }

        private function onServerError(m:Object):void {
            var text:String = ERRORS[m.code] || m.message || m.code;
            if (!loggedIn && screen is LoginScreen) {
                LoginScreen(screen).setStatus(text, true);
                return;
            }
            if (game) game.moveRejected();
            toast(text);
        }

        // ---------- 공용 UI ----------

        public function toast(text:String):void {
            if (toastBox) modalLayer.removeChild(toastBox);
            clearTimeout(toastTimer);
            toastBox = new Sprite();
            var tf:TextField = Theme.text(text, 26, Theme.TEXT, false, 560, "center");
            tf.x = 30;
            tf.y = 18;
            toastBox.graphics.beginFill(0x000000, 0.8);
            toastBox.graphics.drawRoundRect(0, 0, 620, tf.height + 36, 30, 30);
            toastBox.graphics.endFill();
            toastBox.addChild(tf);
            toastBox.x = (Theme.W - 620) / 2;
            toastBox.y = Theme.H - toastBox.height - 140;
            toastBox.mouseEnabled = toastBox.mouseChildren = false;
            modalLayer.addChild(toastBox);
            toastTimer = setTimeout(function ():void {
                if (toastBox) modalLayer.removeChild(toastBox);
                toastBox = null;
            }, 2500);
        }

        public function confirm(text:String, onYes:Function, yesLabel:String = "예", noLabel:String = "아니오"):void {
            closeDialog();
            dialog = new Sprite();
            dimmer(dialog);
            var px:Number = 80;
            var py:Number = 460;
            dialog.graphics.lineStyle(3, Theme.PANEL_LINE);
            dialog.graphics.beginFill(Theme.PANEL);
            dialog.graphics.drawRoundRect(px, py, 560, 340, 36, 36);
            dialog.graphics.endFill();
            var tf:TextField = Theme.text(text, 32, Theme.TEXT, false, 500, "center");
            tf.x = px + 30;
            tf.y = py + 50;
            dialog.addChild(tf);
            var yes:Button = new Button(yesLabel, 240, 92, function ():void {
                closeDialog();
                onYes();
            }, Theme.DANGER, Theme.TEXT);
            yes.x = px + 30;
            yes.y = py + 214;
            dialog.addChild(yes);
            var no:Button = new Button(noLabel, 240, 92, closeDialog, 0x3E7D62, Theme.TEXT);
            no.x = px + 290;
            no.y = py + 214;
            dialog.addChild(no);
            modalLayer.addChildAt(dialog, 0);
            // 봇 모드에서는 확인창을 자동으로 수락한다
            if (bot) {
                var shown:Sprite = dialog;
                setTimeout(function ():void {
                    if (dialog != shown) return;
                    if (botShot) saveShot(botShot.replace(/\.png$/i, "-dialog.png"));
                    yes.press();
                }, 800);
            }
        }

        /** AI 난이도: 서버 값 → 화면 이름 */
        public static const AI_LEVELS:Array = [
            { id: "easy", label: "쉬움" },
            { id: "normal", label: "보통" },
            { id: "hard", label: "어려움" }
        ];

        public static function levelLabel(id:String):String {
            for each (var l:Object in AI_LEVELS) if (l.id == id) return l.label;
            return "";
        }

        /**
         * AI 난이도를 고르는 창. 고르면 바로 AI 대전을 시작한다(play_ai).
         * 마지막으로 고른 난이도를 기억해 강조해 둔다.
         */
        public function chooseAiLevel(text:String, cancelLabel:String = "취소"):void {
            closeDialog();
            dialog = new Sprite();
            dimmer(dialog);
            var px:Number = 80;
            var py:Number = 420;
            dialog.graphics.lineStyle(3, Theme.PANEL_LINE);
            dialog.graphics.beginFill(Theme.PANEL);
            dialog.graphics.drawRoundRect(px, py, 560, 440, 36, 36);
            dialog.graphics.endFill();
            var tf:TextField = Theme.text(text, 32, Theme.TEXT, false, 500, "center");
            tf.x = px + 30;
            tf.y = py + 46;
            dialog.addChild(tf);
            var sub:TextField = Theme.text("난이도를 고르세요", 26, Theme.SUB, false, 500, "center");
            sub.x = px + 30;
            sub.y = py + 150;
            dialog.addChild(sub);

            var last:String = botLevel || prefs.data.aiLevel || "normal";
            var picked:Button = null;
            for (var i:int = 0; i < AI_LEVELS.length; i++) {
                var lv:Object = AI_LEVELS[i];
                var b:Button = new Button(lv.label, 160, 96, startAi(lv.id),
                    lv.id == last ? Theme.DANGER : 0x3E7D62, Theme.TEXT);
                b.x = px + 30 + i * 170;
                b.y = py + 200;
                dialog.addChild(b);
                if (lv.id == last) picked = b;
            }
            var cancel:Button = new Button(cancelLabel, 500, 84, closeDialog, 0x24493A, Theme.SUB);
            cancel.x = px + 30;
            cancel.y = py + 320;
            dialog.addChild(cancel);
            modalLayer.addChildAt(dialog, 0);

            // 봇 모드: --level 로 준 난이도(없으면 보통)를 자동으로 누른다
            if (bot && picked) {
                var shown:Sprite = dialog;
                setTimeout(function ():void {
                    if (dialog != shown) return;
                    if (botShot) saveShot(botShot.replace(/\.png$/i, "-dialog.png"));
                    picked.press();
                }, 800);
            }
        }

        private function startAi(level:String):Function {
            return function ():void {
                closeDialog();
                if (!bot) {
                    prefs.data.aiLevel = level;
                    prefs.flush();
                }
                send({ type: "play_ai", level: level });
            };
        }

        private function closeDialog():void {
            if (dialog) modalLayer.removeChild(dialog);
            dialog = null;
        }

        private function showBusy(text:String):void {
            hideBusy();
            busy = new Sprite();
            dimmer(busy);
            var tf:TextField = Theme.text(text, 34, Theme.TEXT, true, Theme.W, "center");
            tf.y = (Theme.H - tf.height) / 2;
            busy.addChild(tf);
            modalLayer.addChildAt(busy, 0);
        }

        private function hideBusy():void {
            if (busy) modalLayer.removeChild(busy);
            busy = null;
        }

        private static function dimmer(s:Sprite):void {
            s.graphics.beginFill(0x000000, 0.6);
            s.graphics.drawRect(-2000, -2000, Theme.W + 4000, Theme.H + 4000);
            s.graphics.endFill();
        }

        // ---------- 자동 테스트(봇) 모드 ----------

        private function onInvoke(e:InvokeEvent):void {
            var args:Array = e.arguments;
            var opt:Object = {};
            for (var i:int = 0; i < args.length - 1; i++) {
                var a:String = args[i];
                if (a.indexOf("--") == 0) opt[a.substring(2)] = args[i + 1];
            }
            var host:String = opt.host || DEFAULT_SERVER.split(":")[0];
            var port:String = opt.port || DEFAULT_SERVER.split(":")[1];
            if (opt.bot && screen is LoginScreen) {
                bot = true;
                botShot = opt.shot || null;
                botDropAt = int(opt["drop-at"]);
                botMode = opt.mode || "quick";
                botLevel = opt.level || null;
                LoginScreen(screen).fill(opt.bot, host + ":" + port);
                if (botShot) saveShot(botShot.replace(/\.png$/i, "-login.png"));
                LoginScreen(screen).submit();
            } else if (opt.host && screen is LoginScreen) {
                LoginScreen(screen).fill(prefs.data.name || "", host + ":" + port);
            }
        }

        private function botStep(m:Object):void {
            switch (m.type) {
                case "login_ok":
                    trace("[bot] login " + m.name + (client.secure ? " (tls)" : " (plain)"));
                    setTimeout(function ():void {
                        if (!(screen is LobbyScreen)) return;
                        if (botMode == "ai") LobbyScreen(screen).aiMatch();
                        else if (botMode == "wait") LobbyScreen(screen).createRoom();
                        else LobbyScreen(screen).quickMatch();
                    }, 400);
                    break;
                case "reconnect_ok":
                    trace("[bot] reconnect_ok turn=" + (m.game ? m.game.turn : "-"));
                    botMaybeMove();
                    break;
                case "player_disconnected":
                case "player_reconnected":
                    trace("[bot] " + m.type + " " + m.player.name);
                    if (m.type == "player_reconnected") botMaybeMove();
                    break;
                case "game_start":
                    trace("[bot] game_start color=" + m.yourColor);
                    botMaybeMove();
                    break;
                case "moved":
                    botMaybeMove();
                    break;
                case "game_over":
                    trace("[bot] game_over winner=" + m.winner + " reason=" + m.reason
                            + " black=" + m.score.black + " white=" + m.score.white);
                    setTimeout(function ():void {
                        saveShot(botShot);
                        NativeApplication.nativeApplication.exit(0);
                    }, 2000);
                    break;
                case "error":
                    trace("[bot] error " + m.code);
                    break;
            }
        }

        private function botMaybeMove():void {
            setTimeout(function ():void {
                var g:GameScreen = game;
                if (!g || !g.canMove) return;
                if (botDropAt > 0 && !botDropped && g.moveCount >= botDropAt) {
                    botDropped = true;
                    trace("[bot] simulating network drop");
                    client.simulateDrop();
                    return;
                }
                if (botShot && !botMidShotDone && g.moveCount >= 20) {
                    botMidShotDone = true;
                    saveShot(botShot.replace(/\.png$/i, "-mid.png"));
                }
                g.botTap();
            }, 450 + Math.random() * 300);
        }

        private function saveShot(path:String):void {
            if (!path) return;
            try {
                var bd:BitmapData = new BitmapData(stage.stageWidth, stage.stageHeight, false, Theme.BG);
                bd.draw(stage);
                var bytes:ByteArray = bd.encode(bd.rect, new PNGEncoderOptions());
                var fs:FileStream = new FileStream();
                fs.open(new File(path), FileMode.WRITE);
                fs.writeBytes(bytes);
                fs.close();
                trace("[bot] saved " + path);
            } catch (err:Error) {
                trace("[bot] screenshot failed: " + err.message);
            }
        }
    }
}
