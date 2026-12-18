package othello.game {
    import flash.display.Shape;
    import flash.events.Event;
    import flash.utils.getTimer;

    import othello.ui.Theme;

    /** 판 위의 돌 하나. 놓기/뒤집기 애니메이션을 직접 처리한다. */
    public class StoneView extends Shape {
        private static const PLACE_MS:int = 160;
        private static const FLIP_MS:int = 260;

        private var r:Number;
        private var shownColor:int = 0; // 지금 그려져 있는 색
        private var target:int = 0; // 애니메이션이 끝났을 때의 색
        private var mode:int = 0; // 0 없음, 1 놓기, 2 뒤집기
        private var t0:int;
        private var delay:int;

        public function StoneView(radius:Number) {
            r = radius;
            visible = false;
        }

        /** 애니메이션이 끝난 뒤의 최종 색 */
        public function get finalColor():int {
            return target;
        }

        public function setColor(c:int):void {
            stop();
            target = c;
            show(c);
            scaleX = scaleY = 1;
        }

        public function place(c:int):void {
            setColor(c);
            scaleX = scaleY = 0.2;
            start(1, 0);
        }

        public function flipTo(c:int, delayMs:int):void {
            if (target == c) return;
            stop();
            target = c;
            start(2, delayMs);
        }

        private function show(c:int):void {
            shownColor = c;
            graphics.clear();
            visible = c != 0;
            if (c != 0) Theme.drawStone(graphics, c, r);
        }

        private function start(m:int, delayMs:int):void {
            mode = m;
            delay = delayMs;
            t0 = getTimer();
            addEventListener(Event.ENTER_FRAME, onFrame);
        }

        private function stop():void {
            if (mode == 0) return;
            mode = 0;
            removeEventListener(Event.ENTER_FRAME, onFrame);
            if (shownColor != target) show(target);
            scaleX = scaleY = 1;
        }

        private function onFrame(e:Event):void {
            var t:int = getTimer() - t0 - delay;
            if (t < 0) return;
            var p:Number;
            if (mode == 1) {
                p = Math.min(1, t / PLACE_MS);
                var ease:Number = 1 - (1 - p) * (1 - p);
                scaleX = scaleY = 0.2 + 0.8 * ease;
            } else {
                p = Math.min(1, t / FLIP_MS);
                if (p < 0.5) {
                    scaleX = 1 - p * 2;
                } else {
                    if (shownColor != target) show(target);
                    scaleX = (p - 0.5) * 2;
                }
                scaleY = 1 + 0.12 * Math.sin(p * Math.PI);
            }
            if (p >= 1) stop();
        }
    }
}
