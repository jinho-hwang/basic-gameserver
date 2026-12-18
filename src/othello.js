// 오델로(리버시) 게임 규칙. 네트워크와 무관한 순수 로직.
// 좌표: x = 열(0~7, 왼→오), y = 행(0~7, 위→아래)
// 칸 값: 0 = 빈칸, 1 = 흑(BLACK), 2 = 백(WHITE)

export const SIZE = 8;
export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;

const DIRS = [
  [-1, -1], [0, -1], [1, -1],
  [-1, 0],           [1, 0],
  [-1, 1],  [0, 1],  [1, 1],
];

export const opponentOf = (color) => (color === BLACK ? WHITE : BLACK);

export class OthelloGame {
  constructor() {
    this.board = Array.from({ length: SIZE }, () => new Array(SIZE).fill(EMPTY));
    const m = SIZE / 2;
    this.board[m - 1][m - 1] = WHITE;
    this.board[m][m] = WHITE;
    this.board[m - 1][m] = BLACK;
    this.board[m][m - 1] = BLACK;
    this.turn = BLACK; // 흑 선공
    this.over = false;
    this.lastMove = null;
    this.moveCount = 0;
  }

  static inBounds(x, y) {
    return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < SIZE && y >= 0 && y < SIZE;
  }

  get(x, y) {
    return this.board[y][x];
  }

  /** (x,y)에 color가 둘 때 뒤집히는 돌 목록. 둘 수 없으면 빈 배열. */
  flipsFor(x, y, color) {
    if (!OthelloGame.inBounds(x, y) || this.board[y][x] !== EMPTY) return [];
    const opp = opponentOf(color);
    const flips = [];
    for (const [dx, dy] of DIRS) {
      const line = [];
      let cx = x + dx;
      let cy = y + dy;
      while (OthelloGame.inBounds(cx, cy) && this.board[cy][cx] === opp) {
        line.push([cx, cy]);
        cx += dx;
        cy += dy;
      }
      if (line.length > 0 && OthelloGame.inBounds(cx, cy) && this.board[cy][cx] === color) {
        flips.push(...line);
      }
    }
    return flips;
  }

  legalMoves(color = this.turn) {
    const moves = [];
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (this.flipsFor(x, y, color).length > 0) moves.push([x, y]);
      }
    }
    return moves;
  }

  hasMove(color) {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (this.flipsFor(x, y, color).length > 0) return true;
      }
    }
    return false;
  }

  /**
   * color가 (x,y)에 착수. 성공 시 결과 반환, 실패 시 { ok:false, reason }.
   * 착수 후 상대가 둘 곳이 없으면 자동 패스, 둘 다 없으면 게임 종료.
   */
  play(color, x, y) {
    if (this.over) return { ok: false, reason: 'GAME_OVER' };
    if (color !== this.turn) return { ok: false, reason: 'NOT_YOUR_TURN' };
    if (!OthelloGame.inBounds(x, y)) return { ok: false, reason: 'OUT_OF_BOARD' };
    if (this.board[y][x] !== EMPTY) return { ok: false, reason: 'OCCUPIED' };
    const flips = this.flipsFor(x, y, color);
    if (flips.length === 0) return { ok: false, reason: 'ILLEGAL_MOVE' };

    this.board[y][x] = color;
    for (const [fx, fy] of flips) this.board[fy][fx] = color;
    this.lastMove = [x, y];
    this.moveCount++;

    const opp = opponentOf(color);
    let passed = null;
    if (this.hasMove(opp)) {
      this.turn = opp;
    } else if (this.hasMove(color)) {
      passed = opp; // 상대 패스, 같은 사람이 계속
      this.turn = color;
    } else {
      this.over = true;
    }
    return { ok: true, flips, passed, over: this.over };
  }

  score() {
    let black = 0;
    let white = 0;
    for (const row of this.board) {
      for (const c of row) {
        if (c === BLACK) black++;
        else if (c === WHITE) white++;
      }
    }
    return { black, white };
  }

  /** 승자 색(1/2), 무승부면 0. 게임 중이면 null. */
  winner() {
    if (!this.over) return null;
    const { black, white } = this.score();
    if (black === white) return EMPTY;
    return black > white ? BLACK : WHITE;
  }
}
