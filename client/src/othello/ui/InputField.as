package othello.ui {
    import flash.display.Sprite;
    import flash.events.MouseEvent;
    import flash.text.TextField;
    import flash.text.TextFieldType;
    import flash.text.TextFormat;

    public class InputField extends Sprite {
        public var field:TextField;

        public function InputField(w:Number, h:Number, value:String = "", maxChars:int = 20) {
            graphics.beginFill(0xFFFFFF);
            graphics.drawRoundRect(0, 0, w, h, 18, 18);
            graphics.endFill();

            var size:int = Math.round(h * 0.4);
            field = new TextField();
            field.type = TextFieldType.INPUT;
            field.defaultTextFormat = new TextFormat(Theme.FONT, size, 0x222222);
            field.x = 18;
            field.width = w - 36;
            field.height = size * 1.5;
            field.y = (h - field.height) / 2;
            field.maxChars = maxChars;
            field.needsSoftKeyboard = true;
            field.text = value;
            addChild(field);

            // 테두리 영역을 눌러도 입력되게
            addEventListener(MouseEvent.CLICK, function (e:MouseEvent):void {
                if (stage) stage.focus = field;
            });
        }

        public function get value():String {
            return field.text;
        }

        public function set value(v:String):void {
            field.text = v;
        }
    }
}
