import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { OthelloServer } from '../src/server.js';
import { encode, FrameDecoder } from '../src/protocol.js';

let server;
let port;

// 재접속 유예는 짧게(0.3초), 착수 시간은 넉넉하게
before(async () => {
  server = new OthelloServer({ log: () => {}, turnSeconds: 30, reconnectSeconds: 0.3 });
  port = (await server.listen(0, '127.0.0.1')).port;
});
after(() => server.close());

/** AS3 Socket과 같은 방식(uint16 길이 + UTF-8)으로 말하는 테스트 클라이언트 */
function connect(p = port) {
  return new Promise((resolve) => {
    const sock = net.connect(p, '127.0.0.1', () => resolve(client));
    const dec = new FrameDecoder();
    const queue = [];
    const waiters = [];
    sock.on('data', (c) => {
      for (const m of dec.push(c)) {
        const i = waiters.findIndex((w) => w.type === m.type);
        if (i >= 0) waiters.splice(i, 1)[0].resolve(m);
        else queue.push(m);
      }
    });
    const client = {
      sock,
      send: (type, data = {}) => sock.write(encode({ type, ...data })),
      next: (type) =>
        new Promise((res, rej) => {
          const i = queue.findIndex((m) => m.type === type);
          if (i >= 0) return res(queue.splice(i, 1)[0]);
          const t = setTimeout(() => rej(new Error(`timeout waiting ${type}`)), 2000);
          waiters.push({ type, resolve: (m) => { clearTimeout(t); res(m); } });
        }),
      close: () => sock.destroy(),
    };
  });
}

async function login(name, p = port) {
  const c = await connect(p);
  c.send('login', { name });
  c.token = (await c.next('login_ok')).token;
  return c;
}

test('로그인 전에는 다른 요청이 거부된다', async () => {
  const c = await connect();
  c.send('room_list');
  assert.equal((await c.next('error')).code, 'NOT_LOGGED_IN');
  c.close();
});

test('방 만들기 → 입장 → 대국 시작 → 착수 → 기권', async () => {
  const a = await login('앨리스');
  const b = await login('밥');

  a.send('room_create', { title: '한판' });
  const joined = await a.next('room_joined');
  assert.equal(joined.status, 'waiting');

  b.send('room_list');
  const list = await b.next('room_list');
  assert.ok(list.rooms.some((r) => r.roomId === joined.roomId));

  b.send('room_join', { roomId: joined.roomId });
  const [sa, sb] = await Promise.all([a.next('game_start'), b.next('game_start')]);
  assert.equal(sa.yourColor, 1);
  assert.equal(sb.yourColor, 2);
  assert.equal(sa.legalMoves.length, 4);
  assert.equal(sb.legalMoves.length, 0);

  // 백이 먼저 두면 거부
  b.send('move', { x: 2, y: 3 });
  assert.equal((await b.next('error')).code, 'NOT_YOUR_TURN');

  a.send('move', { x: 3, y: 2 });
  const [ma, mb] = await Promise.all([a.next('moved'), b.next('moved')]);
  assert.deepEqual(ma.flips, [[3, 3]]);
  assert.equal(mb.turn, 2);
  assert.ok(mb.legalMoves.length > 0);

  b.send('chat', { text: '안녕' });
  assert.equal((await a.next('chat')).text, '안녕');

  b.send('resign');
  const [oa] = await Promise.all([a.next('game_over'), b.next('game_over')]);
  assert.equal(oa.winner, 1);
  assert.equal(oa.reason, 'resign');

  // 재대국: 흑백 교대
  a.send('rematch');
  b.send('rematch');
  const [ra, rb] = await Promise.all([a.next('game_start'), b.next('game_start')]);
  assert.equal(ra.yourColor, 2);
  assert.equal(rb.yourColor, 1);

  a.close();
  b.close();
});

test('빠른 대전과 대국 중 연결 끊김', async () => {
  const a = await login('A');
  const b = await login('B');
  a.send('quick_match');
  await a.next('room_joined');
  b.send('quick_match');
  await Promise.all([a.next('game_start'), b.next('game_start')]);

  a.close();
  // 바로 지지 않고 재접속 대기 → 유예시간이 지나면 패배
  assert.equal((await b.next('player_disconnected')).player.name, 'A');
  const over = await b.next('game_over');
  assert.equal(over.reason, 'disconnect');
  assert.equal(over.winner, 2);
  assert.equal((await b.next('player_left')).reason, 'disconnect');
  b.close();
});

test('대국 중 끊겼다가 token으로 재접속해서 이어 둔다', async () => {
  const a = await login('재접A');
  const b = await login('재접B');
  a.send('room_create', {});
  const { roomId } = await a.next('room_joined');
  b.send('room_join', { roomId });
  await Promise.all([a.next('game_start'), b.next('game_start')]);

  a.send('move', { x: 3, y: 2 });
  await Promise.all([a.next('moved'), b.next('moved')]);

  b.close(); // 백 차례에 백이 끊김
  const dc = await a.next('player_disconnected');
  assert.equal(dc.player.name, '재접B');

  // 끊긴 동안에는 백 차례이므로 흑이 두면 거부
  a.send('move', { x: 2, y: 2 });
  assert.equal((await a.next('error')).code, 'NOT_YOUR_TURN');

  const b2 = await connect();
  b2.send('reconnect', { token: b.token });
  const ok = await b2.next('reconnect_ok');
  assert.equal(ok.room.roomId, roomId);
  assert.equal(ok.game.yourColor, 2);
  assert.equal(ok.game.turn, 2);
  assert.ok(ok.game.legalMoves.length > 0);
  assert.equal(ok.game.board[2][3], 1); // 끊기기 전 흑의 수가 남아 있다
  assert.equal(ok.game.clockRunning, true);
  assert.equal((await a.next('player_reconnected')).player.name, '재접B');

  const [mx, my] = ok.game.legalMoves[0];
  b2.send('move', { x: mx, y: my });
  const m = await a.next('moved');
  assert.equal(m.color, 2);

  // 유예시간이 지나도 게임은 계속된다
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(server.rooms.get(roomId).status, 'playing');

  a.close();
  b2.close();
});

test('잘못된 token은 거부된다', async () => {
  const c = await connect();
  c.send('reconnect', { token: 'nope' });
  assert.equal((await c.next('error')).code, 'BAD_TOKEN');
  c.close();
});

test('대국이 아닐 때 끊기면 세션이 바로 사라진다', async () => {
  const a = await login('로비');
  a.close();
  await new Promise((r) => setTimeout(r, 50));
  const c = await connect();
  c.send('reconnect', { token: a.token });
  assert.equal((await c.next('error')).code, 'BAD_TOKEN');
  c.close();
});

test('착수 시간을 넘기면 시간패', async () => {
  const fast = new OthelloServer({ log: () => {}, turnSeconds: 0.2, reconnectSeconds: 5 });
  const fp = (await fast.listen(0, '127.0.0.1')).port;
  const a = await login('느림', fp);
  const b = await login('빠름', fp);
  a.send('quick_match');
  await a.next('room_joined');
  b.send('quick_match');
  const [sa] = await Promise.all([a.next('game_start'), b.next('game_start')]);
  assert.equal(sa.timeLimit, 200);
  assert.ok(sa.turnTimeLeft > 0 && sa.turnTimeLeft <= 200);

  // 흑이 아무것도 안 두면 시간패
  const over = await b.next('game_over');
  assert.equal(over.reason, 'timeout');
  assert.equal(over.winner, 2);
  a.close();
  b.close();
  await fast.close();
});

test('상대가 끊겨 있는 동안은 시계가 멈춘다', async () => {
  const fast = new OthelloServer({ log: () => {}, turnSeconds: 0.3, reconnectSeconds: 5 });
  const fp = (await fast.listen(0, '127.0.0.1')).port;
  const a = await login('흑', fp);
  const b = await login('백', fp);
  a.send('quick_match');
  await a.next('room_joined');
  b.send('quick_match');
  await Promise.all([a.next('game_start'), b.next('game_start')]);

  b.close();
  await a.next('player_disconnected');
  await new Promise((r) => setTimeout(r, 500)); // 제한시간(0.3초)보다 오래 기다려도
  const room = [...fast.rooms.values()][0];
  assert.equal(room.status, 'playing'); // 시간패가 나지 않는다

  const b2 = await connect(fp);
  b2.send('reconnect', { token: b.token });
  await b2.next('reconnect_ok');
  // 다시 시계가 흐르고, 흑이 안 두면 시간패
  const over = await b2.next('game_over');
  assert.equal(over.reason, 'timeout');
  assert.equal(over.winner, 2);
  a.close();
  b2.close();
  await fast.close();
});

test('패킷이 여러 조각으로 나뉘어 와도 처리된다', async () => {
  const c = await connect();
  const buf = encode({ type: 'login', name: '조각' });
  for (const byte of buf) c.sock.write(Buffer.from([byte]));
  assert.equal((await c.next('login_ok')).name, '조각');
  c.close();
});

test('상태 조회 포트: 접속자·방·대국 현황', async () => {
  const st = new OthelloServer({ log: () => {}, adminPort: 0 });
  const sp = (await st.listen(0, '127.0.0.1')).port;
  const { address, port: ap } = st.adminAddress;
  assert.equal(address, '127.0.0.1'); // 외부에서는 접속할 수 없다

  const fetchStatus = () =>
    new Promise((resolve, reject) => {
      const s = net.connect(ap, '127.0.0.1');
      let buf = '';
      s.on('data', (d) => (buf += d));
      s.on('end', () => resolve(JSON.parse(buf)));
      s.on('error', reject);
    });

  let snap = await fetchStatus();
  assert.equal(snap.players.length, 0);
  assert.equal(snap.rooms.length, 0);

  const a = await login('상태A', sp);
  const b = await login('상태B', sp);
  const lurker = await connect(sp); // 로그인 안 한 연결
  a.send('quick_match');
  await a.next('room_joined');
  b.send('quick_match');
  await Promise.all([a.next('game_start'), b.next('game_start')]);
  a.send('move', { x: 3, y: 2 });
  await b.next('moved');

  snap = await fetchStatus();
  assert.equal(snap.connections, 3);
  assert.deepEqual(snap.players.map((p) => p.name).sort(), ['상태A', '상태B']);
  const pa = snap.players.find((p) => p.name === '상태A');
  assert.equal(pa.connected, true);
  assert.equal(pa.ip, '127.0.0.1');
  assert.equal(pa.color, 'black');
  assert.equal(snap.rooms.length, 1);
  const g = snap.rooms[0].game;
  assert.equal(snap.rooms[0].status, 'playing');
  assert.equal(g.black, '상태A');
  assert.equal(g.white, '상태B');
  assert.equal(g.moves, 1);
  assert.equal(g.turn, 2);
  assert.deepEqual(g.score, { black: 4, white: 1 });

  // 끊기면 재접속 대기로 보인다
  b.close();
  await a.next('player_disconnected');
  snap = await fetchStatus();
  const pb = snap.players.find((p) => p.name === '상태B');
  assert.equal(pb.connected, false);
  assert.ok(pb.reconnectLeft > 0);
  assert.equal(snap.rooms[0].game.clockRunning, false);

  a.close();
  lurker.close();
  await st.close();
});
