package othello.screens {
    import flash.display.Sprite;
    import flash.events.MouseEvent;
    import flash.events.TimerEvent;
    import flash.text.TextField;
    import flash.utils.Timer;

    import othello.ui.Button;
    import othello.ui.Theme;

    public class LobbyScreen extends Screen {
        private static const ROW_H:Number = 104;
        private static const ROW_GAP:Number = 12;
        private static const MAX_ROWS:int = 6;
        private static const STATUS:Object = { waiting: "대기 중", full: "가득 참", playing: "대국 중" };

        private var quickBtn:Button;
        private var aiBtn:Button;
        private var createBtn:Button;
        private var list:Sprite = new Sprite();
        private var emptyTf:TextField;
        private var refreshTimer:Timer = new Timer(3000);

        public function LobbyScreen(app:Main) {
            super(app);

            var title:TextField = Theme.text("OTHELLO", 44, Theme.TEXT, true);
            title.x = 40;
            title.y = 50;
            addChild(title);
            var me:TextField = Theme.text(app.myName + " 님", 30, Theme.SUB, false, 340, "right");
            me.x = 340;
            me.y = 60;
            addChild(me);

            quickBtn = new Button("빠른 대전", 410, 128, function ():void {
                app.send({ type: "quick_match" });
            });
            quickBtn.x = 40;
            quickBtn.y = 150;
            addChild(quickBtn);

            aiBtn = new Button("AI 대전", 210, 128, function ():void {
                app.chooseAiLevel("컴퓨터와 대전합니다");
            }, 0x5B9BD5, Theme.TEXT);
            aiBtn.x = 470;
            aiBtn.y = 150;
            addChild(aiBtn);

            createBtn = new Button("방 만들기", 310, 96, function ():void {
                app.send({ type: "room_create" });
            }, 0x3E7D62, Theme.TEXT);
            createBtn.x = 40;
            createBtn.y = 300;
            addChild(createBtn);

            var refreshBtn:Button = new Button("새로고침", 310, 96, refresh, 0x3E7D62, Theme.TEXT);
            refreshBtn.x = 370;
            refreshBtn.y = 300;
            addChild(refreshBtn);

            var label:TextField = Theme.text("열린 방", 30, Theme.SUB, true);
            label.x = 40;
            label.y = 440;
            addChild(label);

            list.x = 40;
            list.y = 490;
            addChild(list);

            emptyTf = Theme.text("열린 방이 없습니다.\n빠른 대전이나 방 만들기로 시작하세요.", 28, Theme.SUB, false, 640, "center");
            emptyTf.x = 40;
            emptyTf.y = 620;
            addChild(emptyTf);

            refreshTimer.addEventListener(TimerEvent.TIMER, function (e:TimerEvent):void { refresh(); });
            refreshTimer.start();
            refresh();
        }

        /** 자동 테스트용 */
        public function quickMatch():void {
            quickBtn.press();
        }

        public function aiMatch():void {
            aiBtn.press();
        }

        public function createRoom():void {
            createBtn.press();
        }

        private function refresh():void {
            app.send({ type: "room_list" });
        }

        public function setRooms(rooms:Array):void {
            list.removeChildren();
            // 들어갈 수 있는 방을 위로
            rooms.sort(function (a:Object, b:Object):int {
                return (a.status == "waiting" ? 0 : 1) - (b.status == "waiting" ? 0 : 1) || a.roomId - b.roomId;
            });
            var n:int = Math.min(rooms.length, MAX_ROWS);
            for (var i:int = 0; i < n; i++) {
                var row:Sprite = makeRow(rooms[i]);
                row.y = i * (ROW_H + ROW_GAP);
                list.addChild(row);
            }
            emptyTf.visible = rooms.length == 0;
        }

        private function makeRow(room:Object):Sprite {
            var row:Sprite = new Sprite();
            var open:Boolean = room.status == "waiting";
            Theme.panel(row.graphics, 640, ROW_H, Theme.PANEL, int(Theme.PANEL_LINE), 2);

            var title:TextField = Theme.text(room.title, 32, Theme.TEXT, true, 440);
            title.x = 28;
            title.y = 14;
            row.addChild(title);

            var names:Array = [];
            for each (var p:Object in room.players) names.push(p.name);
            var info:TextField = Theme.text(room.players.length + "/2  ·  " + names.join(", "), 24, Theme.SUB, false, 440);
            info.x = 28;
            info.y = 58;
            row.addChild(info);

            var state:TextField = Theme.text(open ? "입장" : STATUS[room.status], 30, open ? Theme.ACCENT : Theme.SUB, true, 140, "right");
            state.x = 470;
            state.y = (ROW_H - 40) / 2;
            row.addChild(state);

            row.mouseChildren = false;
            if (open) {
                row.buttonMode = true;
                var roomId:int = room.roomId;
                row.addEventListener(MouseEvent.CLICK, function (e:MouseEvent):void {
                    app.send({ type: "room_join", roomId: roomId });
                });
            } else {
                row.alpha = 0.6;
            }
            return row;
        }

        override public function dispose():void {
            refreshTimer.stop();
        }
    }
}
