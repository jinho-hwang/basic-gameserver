package othello.game {
    import flash.display.Shape;
    import flash.display.Sprite;
    import flash.events.MouseEvent;

    import othello.ui.Theme;

    /** 8x8 오델로 판. 좌표는 서버와 같다: x=열, y=행, board[y][x] */
    public class BoardView extends Sprite {
        public static const N:int = 8;

        /** function(x:int, y:int):void — 둘 수 있는 칸을 눌렀을 때 */
        public var onCellTap:Function;
        public var interactive:Boolean = false;

        private var size:Number;
        private var cell:Number;
        private var stones:Vector.<StoneView> = new Vector.<StoneView>();
        private var hints:Shape = new Shape();
        private var marker:Shape = new Shape();
        private var legal:Array = [];

        public function BoardView(size:Number) {
            this.size = size;
            cell = size / N;
            drawBoard();
            addChild(hints);
            for (var i:int = 0; i < N * N; i++) {
                var s:StoneView = new StoneView(cell * 0.42);
                s.x = (i % N + 0.5) * cell;
                s.y = (int(i / N) + 0.5) * cell;
                stones.push(s);
                addChild(s);
            }
            addChild(marker);
            addEventListener(MouseEvent.CLICK, onClick);
        }

        public static function initialBoard():Array {
            var b:Array = [];
            for (var y:int = 0; y < N; y++) {
                var row:Array = [];
                for (var x:int = 0; x < N; x++) row.push(0);
                b.push(row);
            }
            b[3][3] = 2;
            b[4][4] = 2;
            b[3][4] = 1;
            b[4][3] = 1;
            return b;
        }

        private function drawBoard():void {
            var pad:Number = 14;
            graphics.beginFill(Theme.BOARD_FRAME);
            graphics.drawRoundRect(-pad, -pad, size + pad * 2, size + pad * 2, 24, 24);
            graphics.endFill();
            graphics.beginFill(Theme.BOARD);
            graphics.drawRect(0, 0, size, size);
            graphics.endFill();
            graphics.lineStyle(2, Theme.BOARD_LINE);
            for (var i:int = 0; i <= N; i++) {
                graphics.moveTo(i * cell, 0);
                graphics.lineTo(i * cell, size);
                graphics.moveTo(0, i * cell);
                graphics.lineTo(size, i * cell);
            }
            graphics.lineStyle();
            graphics.beginFill(Theme.BOARD_LINE);
            for each (var p:Array in [[2, 2], [2, 6], [6, 2], [6, 6]]) {
                graphics.drawCircle(p[0] * cell, p[1] * cell, 6);
            }
            graphics.endFill();
        }

        private function stone(x:int, y:int):StoneView {
            return stones[y * N + x];
        }

        /** 애니메이션 없이 판 전체를 맞춘다 */
        public function setBoard(b:Array):void {
            for (var y:int = 0; y < N; y++) {
                for (var x:int = 0; x < N; x++) stone(x, y).setColor(b[y][x]);
            }
        }

        /** 애니메이션이 끝났을 때 서버 판과 다른 칸만 바로잡는다 */
        public function syncBoard(b:Array):void {
            for (var y:int = 0; y < N; y++) {
                for (var x:int = 0; x < N; x++) {
                    if (stone(x, y).finalColor != b[y][x]) stone(x, y).setColor(b[y][x]);
                }
            }
        }

        public function applyMove(x:int, y:int, color:int, flips:Array):void {
            stone(x, y).place(color);
            // 놓은 자리에서 가까운 돌부터 차례로 뒤집는다
            for each (var f:Array in flips) {
                var d:int = Math.max(Math.abs(f[0] - x), Math.abs(f[1] - y));
                stone(f[0], f[1]).flipTo(color, 60 + (d - 1) * 70);
            }
        }

        /** 둘 수 있는 자리 표시. color는 두는 사람의 색 */
        public function setLegal(moves:Array, color:int):void {
            legal = moves || [];
            var g:* = hints.graphics;
            g.clear();
            for each (var m:Array in legal) {
                g.beginFill(color == 1 ? 0x000000 : 0xFFFFFF, 0.28);
                g.drawCircle((m[0] + 0.5) * cell, (m[1] + 0.5) * cell, cell * 0.14);
                g.endFill();
            }
        }

        public function get legalMoves():Array {
            return legal;
        }

        public function setLastMove(m:Array):void {
            marker.graphics.clear();
            if (!m) return;
            marker.graphics.beginFill(Theme.DANGER);
            marker.graphics.drawCircle((m[0] + 0.5) * cell, (m[1] + 0.5) * cell, cell * 0.08);
            marker.graphics.endFill();
        }

        public function isLegal(x:int, y:int):Boolean {
            for each (var m:Array in legal) {
                if (m[0] == x && m[1] == y) return true;
            }
            return false;
        }

        /** 코드에서 칸 누르기(자동 테스트용) */
        public function tap(x:int, y:int):void {
            if (interactive && onCellTap != null && isLegal(x, y)) onCellTap(x, y);
        }

        private function onClick(e:MouseEvent):void {
            tap(int(mouseX / cell), int(mouseY / cell));
        }
    }
}
