import { test } from 'node:test';
import assert from 'node:assert/strict';
import tls from 'node:tls';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OthelloServer } from '../src/server.js';
import { encode, FrameDecoder } from '../src/protocol.js';

/** openssl로 localhost용 자체 서명 인증서를 만든다(없으면 테스트를 건너뛴다) */
function makeCert(cn) {
  const dir = mkdtempSync(join(tmpdir(), 'othello-tls-'));
  try {
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-subj', `/CN=${cn}`, '-addext', `subjectAltName=DNS:${cn}`,
      '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'),
    ], { stdio: 'ignore' });
    return { cert: readFileSync(join(dir, 'cert.pem')), key: readFileSync(join(dir, 'key.pem')) };
  } catch {
    return null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const creds = makeCert('localhost');

function connect(port, ca) {
  return new Promise((resolve, reject) => {
    const s = tls.connect({ port, host: '127.0.0.1', servername: 'localhost', ca }, () => resolve(s));
    s.on('error', reject);
  });
}

function reader(s) {
  const dec = new FrameDecoder();
  const msgs = [];
  const waiters = [];
  s.on('data', (d) => {
    msgs.push(...dec.push(d));
    for (const w of waiters.splice(0)) w();
  });
  return (type, ms = 3000) =>
    new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error(`timeout ${type}`)), ms);
      const check = () => {
        const i = msgs.findIndex((m) => m.type === type);
        if (i >= 0) {
          clearTimeout(t);
          res(msgs.splice(i, 1)[0]);
        } else waiters.push(check);
      };
      check();
    });
}

test('TLS 포트로 로그인하고 AI 대국을 시작한다', { skip: !creds && 'openssl 없음' }, async () => {
  const server = new OthelloServer({ log: () => {}, aiThinkMs: [0, 0] });
  await server.listen(0, '127.0.0.1');
  const { port } = await server.listenTls(0, '127.0.0.1', creds);
  const s = await connect(port, creds.cert);
  assert.ok(s.authorized, '인증서 검증 통과');
  const next = reader(s);
  s.write(encode({ type: 'login', name: '암호화' }));
  await next('login_ok');
  s.write(encode({ type: 'play_ai' }));
  const start = await next('game_start');
  assert.equal(start.players.white.ai, true);
  s.destroy();
  await server.close();
});

test('신뢰하지 않는 인증서면 클라이언트가 거부한다', { skip: !creds && 'openssl 없음' }, async () => {
  const server = new OthelloServer({ log: () => {} });
  const { port } = await server.listenTls(0, '127.0.0.1', creds);
  await assert.rejects(connect(port, undefined)); // 시스템 CA로는 자체 서명 인증서를 믿지 않는다
  await server.close();
});

test('reloadTls 후 새 연결은 새 인증서를 받는다', { skip: !creds && 'openssl 없음' }, async () => {
  const renewed = makeCert('localhost');
  const server = new OthelloServer({ log: () => {} });
  const { port } = await server.listenTls(0, '127.0.0.1', creds);
  const before = await connect(port, creds.cert);
  server.reloadTls(renewed);
  const after = await connect(port, renewed.cert);
  assert.notEqual(before.getPeerCertificate().fingerprint256, after.getPeerCertificate().fingerprint256);
  // 기존 연결은 그대로 살아 있다
  assert.equal(before.destroyed, false);
  before.destroy();
  after.destroy();
  await server.close();
});
