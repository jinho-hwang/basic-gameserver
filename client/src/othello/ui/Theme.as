package othello.ui {
    import flash.display.GradientType;
    import flash.display.Graphics;
    import flash.geom.Matrix;
    import flash.text.TextField;
    import flash.text.TextFieldAutoSize;
    import flash.text.TextFormat;

    /** 색상, 글꼴, 공용 그리기 함수. 화면은 720x1280(세로) 기준 좌표로 만든다. */
    public class Theme {
        public static const W:int = 720;
        public static const H:int = 1280;

        public static const BG:uint = 0x12261E;
        public static const PANEL:uint = 0x1C3A2E;
        public static const PANEL_LINE:uint = 0x2C5444;
        public static const BOARD:uint = 0x2F7D51;
        public static const BOARD_LINE:uint = 0x1D5638;
        public static const BOARD_FRAME:uint = 0x0C1A14;
        public static const ACCENT:uint = 0xF2C14E;
        public static const TEXT:uint = 0xFFFFFF;
        public static const SUB:uint = 0xA8C4B6;
        public static const DANGER:uint = 0xE5675A;
        public static const DARK:uint = 0x12261E;

        public static const FONT:String = "_sans";

        public static function text(str:String, size:int, color:uint = 0xFFFFFF, bold:Boolean = false,
                                    width:Number = 0, align:String = "left"):TextField {
            var tf:TextField = new TextField();
            var fmt:TextFormat = new TextFormat(FONT, size, color, bold);
            fmt.align = align;
            tf.defaultTextFormat = fmt;
            tf.selectable = false;
            tf.mouseEnabled = false;
            tf.multiline = true;
            if (width > 0) {
                tf.width = width;
                tf.wordWrap = true;
            }
            tf.autoSize = TextFieldAutoSize.LEFT;
            tf.text = str;
            return tf;
        }

        /** 원점(0,0)을 중심으로 돌을 그린다. color: 1=흑, 2=백 */
        public static function drawStone(g:Graphics, color:int, r:Number):void {
            var m:Matrix = new Matrix();
            m.createGradientBox(r * 2.2, r * 2.2, 0, -r * 1.4, -r * 1.4);
            // 그림자
            g.beginFill(0x000000, 0.25);
            g.drawCircle(r * 0.06, r * 0.1, r);
            g.endFill();
            if (color == 1) {
                g.beginGradientFill(GradientType.RADIAL, [0x5A5A5A, 0x0A0A0A], [1, 1], [0, 200], m);
            } else {
                g.lineStyle(1, 0xB0B0B0);
                g.beginGradientFill(GradientType.RADIAL, [0xFFFFFF, 0xD8D8D8], [1, 1], [0, 220], m);
            }
            g.drawCircle(0, 0, r);
            g.endFill();
            g.lineStyle();
        }

        public static function panel(g:Graphics, w:Number, h:Number, fill:uint = 0x1C3A2E, line:int = -1, thick:Number = 3):void {
            if (line >= 0) g.lineStyle(thick, uint(line));
            g.beginFill(fill);
            g.drawRoundRect(0, 0, w, h, 28, 28);
            g.endFill();
            g.lineStyle();
        }
    }
}
