import { readFileSync, statSync } from 'node:fs';
import { OthelloServer } from './server.js';

const port = Number(process.env.PORT ?? 9000);
const host = process.env.HOST ?? '0.0.0.0';

const log = (msg) => console.log(`${new Date().toISOString()} ${msg}`);

const server = new OthelloServer({
  log,
  turnSeconds: Number(process.env.TURN_SECONDS ?? 30),
  reconnectSeconds: Number(process.env.RECONNECT_SECONDS ?? 30),
  adminPort: Number(process.env.ADMIN_PORT ?? 9001), // 127.0.0.1 전용 상태 조회 포트
  maxConnectionsPerIp: Number(process.env.MAX_CONN_PER_IP ?? 50),
  maxMessagesPerSecond: Number(process.env.MAX_MSG_PER_SEC ?? 30),
});
const addr = await server.listen(port, host);
log(
  `Othello server listening on ${addr.address}:${addr.port} ` +
    `(turn ${server.turnMs / 1000}s, reconnect ${server.reconnectMs / 1000}s, ` +
    `status on 127.0.0.1:${server.adminAddress.port})`,
);

// ---------- TLS (optional) ----------
// TLS_PORT=9443 TLS_CERT=server-cert.crt,chain.crt TLS_KEY=server.key
// TLS_CERT may list several files separated by commas; they are joined in order (server certificate first, then the intermediate chain).
const tlsPort = process.env.TLS_PORT ? Number(process.env.TLS_PORT) : null;
if (tlsPort) {
  const certFiles = (process.env.TLS_CERT ?? '').split(',').map((f) => f.trim()).filter(Boolean);
  const keyFile = process.env.TLS_KEY;
  const loadCreds = () => ({
    cert: certFiles.map((f) => readFileSync(f, 'utf8').trim() + '\n').join(''),
    key: readFileSync(keyFile),
  });
  const stamp = () => [...certFiles, keyFile].map((f) => statSync(f).mtimeMs).join('/');
  try {
    const taddr = await server.listenTls(tlsPort, host, loadCreds());
    log(`TLS listening on ${taddr.address}:${taddr.port} (cert ${certFiles.join(', ')})`);
    // When the certificate files are renewed, swap them in without a restart (checked every 10 minutes)
    let last = stamp();
    setInterval(() => {
      try {
        const now = stamp();
        if (now === last) return;
        server.reloadTls(loadCreds());
        last = now;
        log('[tls] certificate reloaded');
      } catch (err) {
        log(`[tls] certificate reload failed: ${err.message}`);
      }
    }, 10 * 60_000).unref();
  } catch (err) {
    // A bad certificate must not stop the plain port: log it and keep running
    log(`[tls] could not start TLS: ${err.message}`);
  }
}

const shutdown = async () => {
  log('shutting down...');
  await server.close();
  process.exit(0);
};
// 마지막 안전장치: 예상 못 한 예외로 프로세스 전체(모든 대국)가 죽지 않게 기록만 하고 계속 돌린다
process.on('uncaughtException', (err) => log(`[fatal] uncaught ${err.stack ?? err}`));
process.on('unhandledRejection', (err) => log(`[fatal] unhandled rejection ${err?.stack ?? err}`));

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
