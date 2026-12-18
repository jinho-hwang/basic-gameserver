import { OthelloServer } from './server.js';

const port = Number(process.env.PORT ?? 9000);
const host = process.env.HOST ?? '0.0.0.0';

const server = new OthelloServer({
  turnSeconds: Number(process.env.TURN_SECONDS ?? 30),
  reconnectSeconds: Number(process.env.RECONNECT_SECONDS ?? 30),
});
const addr = await server.listen(port, host);
console.log(
  `Othello server listening on ${addr.address}:${addr.port} ` +
    `(turn ${server.turnMs / 1000}s, reconnect ${server.reconnectMs / 1000}s)`,
);

const shutdown = async () => {
  console.log('shutting down...');
  await server.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
