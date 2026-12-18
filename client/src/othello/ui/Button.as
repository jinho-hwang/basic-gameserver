package othello.ui {
    import flash.display.Sprite;
    import flash.events.MouseEvent;
    import flash.text.TextField;

    public class Button extends Sprite {
        private var _w:Number;
        private var _h:Number;
        private var color:uint;
        private var label:TextField;
        private var handler:Function;
        private var _enabled:Boolean = true;
        private var pressed:Boolean = false;

        public function Button(text:String, w:Number, h:Number, handler:Function,
                               color:uint = 0xF2C14E, textColor:uint = 0x12261E) {
            _w = w;
            _h = h;
            this.color = color;
            this.handler = handler;
            label = Theme.text(text, Math.round(h * 0.36), textColor, true, w, "center");
            addChild(label);
            mouseChildren = false;
            buttonMode = true;
            draw();
            addEventListener(MouseEvent.MOUSE_DOWN, onDown);
            addEventListener(MouseEvent.MOUSE_UP, onUp);
            addEventListener(MouseEvent.ROLL_OUT, onUp);
            addEventListener(MouseEvent.CLICK, onClick);
        }

        public function set text(value:String):void {
            label.text = value;
            draw();
        }

        public function get enabled():Boolean {
            return _enabled;
        }

        public function set enabled(value:Boolean):void {
            _enabled = value;
            alpha = value ? 1 : 0.35;
            buttonMode = value;
        }

        /** 코드에서 누르기(자동 테스트용) */
        public function press():void {
            if (_enabled && handler != null) handler();
        }

        private function onDown(e:MouseEvent):void {
            pressed = _enabled;
            draw();
        }

        private function onUp(e:MouseEvent):void {
            pressed = false;
            draw();
        }

        private function onClick(e:MouseEvent):void {
            press();
        }

        private function draw():void {
            graphics.clear();
            graphics.beginFill(color);
            graphics.drawRoundRect(0, 0, _w, _h, 24, 24);
            graphics.endFill();
            if (pressed) {
                graphics.beginFill(0x000000, 0.18);
                graphics.drawRoundRect(0, 0, _w, _h, 24, 24);
                graphics.endFill();
            }
            label.y = (_h - label.height) / 2 + (pressed ? 2 : 0);
        }
    }
}
