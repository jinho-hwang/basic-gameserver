import { OthelloServer } from './server.js';

const port = Number(process.env.PORT ?? 9000);
const host = process.env.HOST ?? '0.0.0.0';

const log = (msg) => console.log(`${new Date().toISOString()} ${msg}`);

const server = new OthelloServer({
  log,
  turnSeconds: Number(process.env.TURN_SECONDS ?? 30),
  reconnectSeconds: Number(process.env.RECONNECT_SECONDS ?? 30),
});
const addr = await server.listen(port, host);
log(
  `Othello server listening on ${addr.address}:${addr.port} ` +
    `(turn ${server.turnMs / 1000}s, reconnect ${server.reconnectMs / 1000}s)`,
);

const shutdown = async () => {
  log('shutting down...');
  await server.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
