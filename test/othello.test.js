import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OthelloGame, BLACK, WHITE, EMPTY } from '../src/othello.js';

test('초기 배치와 흑의 첫 합법수 4개', () => {
  const g = new OthelloGame();
  assert.deepEqual(g.score(), { black: 2, white: 2 });
  assert.equal(g.turn, BLACK);
  const moves = g.legalMoves().map(([x, y]) => `${x},${y}`).sort();
  assert.deepEqual(moves, ['2,3', '3,2', '4,5', '5,4'].sort());
});

test('착수하면 돌이 뒤집히고 턴이 넘어간다', () => {
  const g = new OthelloGame();
  const r = g.play(BLACK, 3, 2);
  assert.equal(r.ok, true);
  assert.deepEqual(r.flips, [[3, 3]]);
  assert.equal(g.get(3, 3), BLACK);
  assert.equal(g.turn, WHITE);
  assert.deepEqual(g.score(), { black: 4, white: 1 });
});

test('잘못된 착수는 거부된다', () => {
  const g = new OthelloGame();
  assert.equal(g.play(WHITE, 3, 2).reason, 'NOT_YOUR_TURN');
  assert.equal(g.play(BLACK, 0, 0).reason, 'ILLEGAL_MOVE');
  assert.equal(g.play(BLACK, 3, 3).reason, 'OCCUPIED');
  assert.equal(g.play(BLACK, 8, 0).reason, 'OUT_OF_BOARD');
  assert.equal(g.play(BLACK, 1.5, 0).reason, 'OUT_OF_BOARD');
});

test('상대가 둘 곳이 없으면 패스, 둘 다 없으면 종료', () => {
  const g = new OthelloGame();
  for (const row of g.board) row.fill(EMPTY);
  // 흑 B W _  → 흑이 (3,0)에 두면 백 전멸 → 둘 다 못 둠 → 종료
  g.board[0][0] = BLACK;
  g.board[0][1] = WHITE;
  g.board[0][2] = WHITE;
  g.turn = BLACK;
  const r = g.play(BLACK, 3, 0);
  assert.equal(r.ok, true);
  assert.equal(r.over, true);
  assert.equal(g.winner(), BLACK);

  // 패스 상황: 흑이 둔 뒤 백은 둘 곳이 없고 흑은 있음
  const h = new OthelloGame();
  for (const row of h.board) row.fill(EMPTY);
  h.board[0][0] = BLACK;
  h.board[0][1] = WHITE;
  h.board[2][0] = BLACK;
  h.board[2][1] = WHITE;
  h.turn = BLACK;
  const r2 = h.play(BLACK, 2, 0);
  assert.equal(r2.ok, true);
  assert.equal(r2.passed, WHITE);
  assert.equal(h.turn, BLACK);
  assert.equal(h.over, false);
});

test('랜덤 대국이 항상 정상 종료된다', () => {
  for (let i = 0; i < 50; i++) {
    const g = new OthelloGame();
    let guard = 0;
    while (!g.over && guard++ < 100) {
      const moves = g.legalMoves();
      const [x, y] = moves[Math.floor(Math.random() * moves.length)];
      assert.equal(g.play(g.turn, x, y).ok, true);
    }
    assert.equal(g.over, true);
    const { black, white } = g.score();
    assert.ok(black + white <= 64);
  }
});
