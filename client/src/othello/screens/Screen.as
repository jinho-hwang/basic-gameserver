package othello.screens {
    import flash.display.Sprite;

    /** 화면 기본 클래스. app은 Main(기본 패키지)이다. */
    public class Screen extends Sprite {
        protected var app:Main;

        public function Screen(app:Main) {
            this.app = app;
        }

        /** 화면을 떠날 때 타이머·리스너 정리 */
        public function dispose():void {
        }
    }
}
