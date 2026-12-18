package othello.game {
    import flash.display.Shape;
    import flash.display.Sprite;
    import flash.text.TextField;

    import othello.ui.Theme;

    /** 플레이어 한 명의 정보 표시(돌 색, 이름, 점수, 차례/연결 상태) */
    public class PlayerPanel extends Sprite {
        public static const H:Number = 120;

        private var w:Number;
        private var stone:Shape = new Shape();
        private var nameTf:TextField;
        private var noteTf:TextField;
        private var scoreTf:TextField;
        private var active:Boolean = false;

        public function PlayerPanel(w:Number) {
            this.w = w;
            stone.x = 66;
            stone.y = H / 2;
            addChild(stone);
            nameTf = Theme.text("", 34, Theme.TEXT, true, w - 300);
            nameTf.x = 122;
            nameTf.y = 18;
            addChild(nameTf);
            noteTf = Theme.text("", 24, Theme.SUB, false, w - 300);
            noteTf.x = 122;
            noteTf.y = 66;
            addChild(noteTf);
            scoreTf = Theme.text("", 60, Theme.TEXT, true, 150, "right");
            scoreTf.x = w - 180;
            scoreTf.y = (H - 76) / 2;
            addChild(scoreTf);
            draw();
        }

        public function setPlayer(name:String, color:int):void {
            nameTf.text = name;
            stone.graphics.clear();
            if (color != 0) Theme.drawStone(stone.graphics, color, 36);
        }

        public function setScore(n:int):void {
            scoreTf.text = String(n);
        }

        public function clearScore():void {
            scoreTf.text = "";
        }

        public function setNote(text:String, color:uint = 0xA8C4B6):void {
            noteTf.textColor = color;
            noteTf.text = text;
        }

        public function setActive(value:Boolean):void {
            if (active == value) return;
            active = value;
            draw();
        }

        private function draw():void {
            graphics.clear();
            Theme.panel(graphics, w, H, Theme.PANEL, active ? int(Theme.ACCENT) : int(Theme.PANEL_LINE), active ? 5 : 2);
        }
    }
}
