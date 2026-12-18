package othello.screens {
    import flash.display.Shape;
    import flash.text.TextField;

    import othello.ui.Button;
    import othello.ui.InputField;
    import othello.ui.Theme;

    public class LoginScreen extends Screen {
        private var nameIn:InputField;
        private var serverIn:InputField;
        private var statusTf:TextField;
        private var connectBtn:Button;

        public function LoginScreen(app:Main, name:String, server:String, status:String = "") {
            super(app);

            var deco:Shape = new Shape();
            deco.x = Theme.W / 2 - 50;
            deco.y = 200;
            Theme.drawStone(deco.graphics, 1, 46);
            addChild(deco);
            var deco2:Shape = new Shape();
            deco2.x = Theme.W / 2 + 50;
            deco2.y = 200;
            Theme.drawStone(deco2.graphics, 2, 46);
            addChild(deco2);

            var title:TextField = Theme.text("OTHELLO", 96, Theme.TEXT, true, Theme.W, "center");
            title.y = 270;
            addChild(title);

            var label1:TextField = Theme.text("닉네임", 30, Theme.SUB);
            label1.x = 80;
            label1.y = 480;
            addChild(label1);
            nameIn = new InputField(560, 92, name, 20);
            nameIn.x = 80;
            nameIn.y = 525;
            addChild(nameIn);

            // 서버 주소 칸은 개발용 빌드에서만 보인다(릴리스는 Main.DEFAULT_SERVER 고정)
            var y:Number = 680;
            if (Main.DEV) {
                var label2:TextField = Theme.text("서버 주소 (개발용)", 30, Theme.SUB);
                label2.x = 80;
                label2.y = 650;
                addChild(label2);
                serverIn = new InputField(560, 92, server, 60);
                serverIn.x = 80;
                serverIn.y = 695;
                addChild(serverIn);
                y = 850;
            }

            connectBtn = new Button("접속", 560, 112, submit);
            connectBtn.x = 80;
            connectBtn.y = y;
            addChild(connectBtn);

            statusTf = Theme.text(status, 28, Theme.DANGER, false, 560, "center");
            statusTf.x = 80;
            statusTf.y = y + 150;
            addChild(statusTf);
        }

        public function fill(name:String, server:String):void {
            nameIn.value = name;
            if (serverIn) serverIn.value = server;
        }

        public function submit():void {
            var name:String = trim(nameIn.value);
            if (!name) {
                setStatus("닉네임을 입력하세요", true);
                return;
            }
            var server:String = (serverIn ? trim(serverIn.value) : "") || Main.DEFAULT_SERVER;
            var host:String = server;
            var port:int = 9000;
            var i:int = server.lastIndexOf(":");
            if (i > 0) {
                host = server.substring(0, i);
                port = int(server.substring(i + 1)) || 9000;
            }
            connectBtn.enabled = false;
            setStatus("접속 중...", false);
            app.connect(name, host, port);
        }

        public function setStatus(text:String, isError:Boolean):void {
            statusTf.textColor = isError ? Theme.DANGER : Theme.SUB;
            statusTf.text = text;
            if (isError) connectBtn.enabled = true;
        }

        private static function trim(s:String):String {
            return s ? s.replace(/^\s+|\s+$/g, "") : "";
        }
    }
}
