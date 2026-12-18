import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { OthelloGame, BLACK, WHITE } from '../src/othello.js';
import { chooseMove } from '../src/ai.js';
import { OthelloServer } from '../src/server.js';
import { encode, FrameDecoder } from '../src/protocol.js';

test('AI는 항상 합법수를 두고, 둘 곳이 없으면 null', () => {
  for (let i = 0; i < 5; i++) {
    const g = new OthelloGame();
    while (!g.over) {
      const m = chooseMove(g.board, g.turn, 'normal');
      assert.ok(m, 'legal move exists');
      assert.equal(g.play(g.turn, m[0], m[1]).ok, true);
    }
  }
  const g = new OthelloGame();
  for (const row of g.board) row.fill(BLACK);
  assert.equal(chooseMove(g.board, WHITE), null);
});

test('AI(보통)는 무작위로 두는 상대에게 대부분 이긴다', () => {
  let wins = 0;
  for (let i = 0; i < 20; i++) {
    const g = new OthelloGame();
    const aiColor = i % 2 ? BLACK : WHITE;
    while (!g.over) {
      let m;
      if (g.turn === aiColor) m = chooseMove(g.board, g.turn, 'normal');
      else {
        const ms = g.legalMoves();
        m = ms[Math.floor(Math.random() * ms.length)];
      }
      g.play(g.turn, m[0], m[1]);
    }
    if (g.winner() === aiColor) wins++;
  }
  assert.ok(wins >= 16, `AI won ${wins}/20`);
});

// ---------- 서버 연동 ----------

function client(port) {
  return new Promise((resolve) => {
    const sock = net.connect(port, '127.0.0.1', () => resolve(c));
    const dec = new FrameDecoder();
    const queue = [];
    const waiters = [];
    sock.on('data', (d) => {
      for (const m of dec.push(d)) {
        const i = waiters.findIndex((w) => w.types.includes(m.type));
        if (i >= 0) waiters.splice(i, 1)[0].resolve(m);
        else queue.push(m);
      }
    });
    const c = {
      send: (type, data = {}) => sock.write(encode({ type, ...data })),
      /** type 이 types 중 하나인 다음 메시지 (문자열 하나도 가능) */
      next: (types, ms = 3000) =>
        new Promise((res, rej) => {
          types = [].concat(types);
          const i = queue.findIndex((m) => types.includes(m.type));
          if (i >= 0) return res(queue.splice(i, 1)[0]);
          const w = { types, resolve: (m) => { clearTimeout(t); res(m); } };
          const t = setTimeout(() => {
            waiters.splice(waiters.indexOf(w), 1);
            rej(new Error(`timeout waiting ${types}`));
          }, ms);
          waiters.push(w);
        }),
      drain: () => queue.splice(0),
      close: () => sock.destroy(),
    };
  });
}

async function startServer() {
  const server = new OthelloServer({ log: () => {}, aiThinkMs: [0, 0], maxMessagesPerSecond: 10_000 });
  const port = (await server.listen(0, '127.0.0.1')).port;
  return { server, port };
}

async function login(port, name) {
  const c = await client(port);
  c.send('login', { name });
  await c.next('login_ok');
  return c;
}

/** 사람 쪽은 무작위로 두면서 대국을 끝까지 진행한다 */
async function playOut(c, start) {
  let state = start;
  for (;;) {
    if (state.legalMoves.length > 0) {
      const [x, y] = state.legalMoves[Math.floor(Math.random() * state.legalMoves.length)];
      c.send('move', { x, y });
    }
    const m = await c.next(['moved', 'game_over']);
    if (m.type === 'game_over') return m;
    state = m;
  }
}

test('로비에서 AI 대전 → 끝까지 두기 → 재대국 → 나가면 방 정리', async () => {
  const { server, port } = await startServer();
  const a = await login(port, '사람');
  a.send('play_ai');
  const joined = await a.next('room_joined');
  assert.equal(joined.title, 'AI 대전');
  const start = await a.next('game_start');
  assert.equal(start.yourColor, BLACK); // 먼저 들어온 사람이 흑
  assert.equal(start.players.white.name, '컴퓨터');
  assert.equal(start.players.white.ai, true);

  // AI 방은 로비 목록에 안 보인다
  const other = await login(port, '구경꾼');
  other.send('room_list');
  assert.equal((await other.next('room_list')).rooms.length, 0);

  const over = await playOut(a, start);
  assert.equal(over.reason, 'normal');

  // 재대국: AI가 바로 수락, 흑백이 바뀐다
  a.drain();
  a.send('rematch');
  const again = await a.next('game_start');
  assert.equal(again.yourColor, WHITE);
  // 이번엔 AI(흑)가 먼저 둔다
  const firstAi = await a.next('moved');
  assert.equal(firstAi.color, BLACK);

  a.send('room_leave');
  await a.next('room_left');
  assert.equal(server.rooms.size, 0);

  a.close();
  other.close();
  await server.close();
});

test('어려움 AI는 보통 AI보다 강하다', () => {
  // 서로 흑백을 바꿔 가며 겨룬다(노이즈가 있어 매판 다르다)
  let hardWins = 0;
  const games = 10;
  for (let g = 0; g < games; g++) {
    const game = new OthelloGame();
    const hardColor = g % 2 === 0 ? BLACK : WHITE;
    while (!game.over) {
      const level = game.turn === hardColor ? 'hard' : 'normal';
      const mv = chooseMove(game.board, game.turn, level);
      game.play(game.turn, mv[0], mv[1]);
    }
    if (game.winner() === hardColor) hardWins++;
  }
  assert.ok(hardWins >= 6, `hard won ${hardWins}/${games}`);
});

test('상대를 기다리는 방에 AI를 들인다', async () => {
  const { server, port } = await startServer();
  const a = await login(port, '대기');
  a.send('quick_match');
  const joined = await a.next('room_joined');
  a.send('play_ai', { level: 'easy' });
  const start = await a.next('game_start');
  assert.equal(start.roomId, joined.roomId);
  assert.equal(start.players.white.name, '컴퓨터');
  assert.equal(start.players.white.level, 'easy');

  // 빠른 대전 대기열에서 빠졌으므로 다른 사람은 새 방을 받는다
  const b = await login(port, '늦게온사람');
  b.send('quick_match');
  const bj = await b.next('room_joined');
  assert.notEqual(bj.roomId, joined.roomId);

  // 대국 중에는 AI를 또 부를 수 없다
  a.send('play_ai');
  assert.equal((await a.next('error')).code, 'CANNOT_ADD_AI');

  a.close();
  b.close();
  await server.close();
});

test('AI 대전 중 연결이 끊기면 AI는 기다리고, 돌아오면 이어서 둔다', async () => {
  const server = new OthelloServer({ log: () => {}, aiThinkMs: [0, 0], reconnectSeconds: 5, maxMessagesPerSecond: 10_000 });
  const port = (await server.listen(0, '127.0.0.1')).port;
  const a = await client(port);
  a.send('login', { name: '끊김' });
  const { token } = await a.next('login_ok');
  a.send('play_ai');
  const start = await a.next('game_start');
  const [x, y] = start.legalMoves[0];
  a.close(); // 흑이 두기 직전에 끊김
  await new Promise((r) => setTimeout(r, 100));
  const room = [...server.rooms.values()][0];
  assert.equal(room.game.moveCount, 0); // AI 차례가 아니므로 당연히 그대로

  const a2 = await client(port);
  a2.send('reconnect', { token });
  const ok = await a2.next('reconnect_ok');
  assert.equal(ok.game.turn, BLACK);
  a2.send('move', { x, y });
  await a2.next('moved'); // 내 수
  const ai = await a2.next('moved'); // AI 응수
  assert.equal(ai.color, WHITE);

  a2.close();
  await server.close();
});
