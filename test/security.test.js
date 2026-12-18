import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { OthelloServer } from '../src/server.js';
import { encode, FrameDecoder } from '../src/protocol.js';

function client(port) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(port, '127.0.0.1', () => resolve(c));
    sock.on('error', reject);
    const dec = new FrameDecoder();
    const msgs = [];
    let closed = false;
    const waiters = [];
    sock.on('data', (d) => {
      for (const m of dec.push(d)) msgs.push(m);
      for (const w of waiters.splice(0)) w();
    });
    sock.on('close', () => {
      closed = true;
      for (const w of waiters.splice(0)) w();
    });
    const c = {
      sock,
      msgs,
      get closed() {
        return closed;
      },
      send: (o) => sock.write(encode(o)),
      /** 조건이 참이 될 때까지 기다린다 */
      until: (pred, ms = 2000) =>
        new Promise((res, rej) => {
          const t = setTimeout(() => rej(new Error('timeout')), ms);
          const check = () => {
            if (pred()) {
              clearTimeout(t);
              res();
            } else waiters.push(check);
          };
          check();
        }),
      close: () => sock.destroy(),
    };
  });
}

async function start(opts = {}) {
  const server = new OthelloServer({ log: () => {}, ...opts });
  const port = (await server.listen(0, '127.0.0.1')).port;
  return { server, port };
}

test('Object.prototype 이름의 type을 보내도 서버가 죽지 않는다', async () => {
  const { server, port } = await start();
  const c = await client(port);
  c.send({ type: 'login', name: '공격' });
  await c.until(() => c.msgs.some((m) => m.type === 'login_ok'));
  for (const type of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', '__defineGetter__', 'valueOf']) {
    c.send({ type });
  }
  await c.until(() => c.msgs.filter((m) => m.code === 'UNKNOWN_TYPE').length === 6);
  // 서버는 여전히 정상 응답
  c.send({ type: 'room_list' });
  await c.until(() => c.msgs.some((m) => m.type === 'room_list'));
  c.close();
  await server.close();
});

test('JSON이 아닌 값/이상한 필드도 견딘다', async () => {
  const { server, port } = await start();
  const c = await client(port);
  for (const body of ['null', '123', '[]', '"x"', '{"type":null}', '{"type":{"a":1}}']) {
    const buf = Buffer.from(body);
    const h = Buffer.alloc(2);
    h.writeUInt16BE(buf.length);
    c.sock.write(Buffer.concat([h, buf]));
  }
  c.send({ type: 'login', name: { evil: true } });
  c.send({ type: 'login', name: '정상' });
  await c.until(() => c.msgs.some((m) => m.type === 'login_ok'));
  c.send({ type: 'move', x: '3', y: [2] });
  c.send({ type: 'room_join', roomId: { $gt: 0 } });
  c.send({ type: 'play_ai', level: '__proto__' });
  await c.until(() => c.msgs.some((m) => m.type === 'game_start'));
  c.close();
  await server.close();
});

test('로그인하지 않은 연결은 제한시간 뒤 끊긴다', async () => {
  const { server, port } = await start({ loginTimeoutMs: 200 });
  const idle = await client(port);
  const ok = await client(port);
  ok.send({ type: 'login', name: '정상' });
  await idle.until(() => idle.closed, 1500);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(ok.closed, false);
  ok.close();
  await server.close();
});

test('IP당 연결 수를 넘으면 거부한다', async () => {
  const { server, port } = await start({ maxConnectionsPerIp: 3 });
  const cs = [await client(port), await client(port), await client(port)];
  const extra = await client(port);
  await extra.until(() => extra.closed);
  assert.equal(extra.msgs[0]?.code, 'TOO_MANY_CONNECTIONS');
  // 하나를 닫으면 다시 받는다
  cs[0].close();
  await new Promise((r) => setTimeout(r, 100));
  const again = await client(port);
  again.send({ type: 'login', name: '다시' });
  await again.until(() => again.msgs.some((m) => m.type === 'login_ok'));
  for (const c of [...cs, again]) c.close();
  await server.close();
});

test('메시지를 너무 빨리 보내면 끊는다', async () => {
  const { server, port } = await start({ maxMessagesPerSecond: 10 });
  const c = await client(port);
  c.send({ type: 'login', name: '도배' });
  for (let i = 0; i < 50; i++) c.send({ type: 'room_list' });
  await c.until(() => c.closed);
  assert.ok(c.msgs.some((m) => m.code === 'RATE_LIMITED'));
  await server.close();
});
