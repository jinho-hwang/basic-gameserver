// Load test: opens many bot connections against the server; each logs in → quick match → plays random moves.
// After a game ends it asks for a rematch, so the load stays constant.
//
//   node tools/loadtest.js --host 117.52.74.208 --port 9000 --stages 1000:60,2000:60,3800:90
//
// --stages  "connections:seconds to hold" list. Ramps up to each target at --rate per second, then holds
// --rate    new connections per second (default 100)
// --think   min~max milliseconds a bot waits before each move (default 1000-3000)
//
// Every 5 seconds it prints: connections, logins, bots in a game, moves per second,
// and move latency (from sending a move to receiving the server's moved response) p50/p95/p99/max.
import net from 'node:net';
import { encode, FrameDecoder } from '../src/protocol.js';

const opt = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => (a.startsWith('--') ? [...acc, [a.slice(2), arr[i + 1]]] : acc), []),
);
const HOST = opt.host ?? '127.0.0.1';
const PORT = Number(opt.port ?? 9000);
const RATE = Number(opt.rate ?? 100);
const [THINK_MIN, THINK_MAX] = (opt.think ?? '1000-3000').split('-').map(Number);
const STAGES = (opt.stages ?? '100:20').split(',').map((s) => s.split(':').map(Number));

const stats = {
  connectFail: 0,
  closedUnexpected: 0,
  errors: {},
  moves: 0,
  games: 0,
  lat: [],
};
const bots = [];
let stopping = false;
let nextId = 1;

class Bot {
  constructor() {
    this.id = nextId++;
    this.connected = false;
    this.loggedIn = false;
    this.inGame = false;
    this.pending = null; // when the move was sent
    this.dec = new FrameDecoder();
    this.sock = net.connect(PORT, HOST);
    this.sock.setNoDelay(true);
    this.sock.on('connect', () => {
      this.connected = true;
      this.send({ type: 'login', name: `lt${this.id}` });
    });
    this.sock.on('data', (c) => {
      for (const m of this.dec.push(c)) this.onMessage(m);
    });
    this.sock.on('error', () => {
      if (!this.connected) stats.connectFail++;
    });
    this.sock.on('close', () => {
      if (this.connected && !stopping) stats.closedUnexpected++;
      this.connected = this.loggedIn = this.inGame = false;
      clearTimeout(this.timer);
    });
  }

  send(o) {
    if (!this.sock.destroyed) this.sock.write(encode(o));
  }

  onMessage(m) {
    switch (m.type) {
      case 'login_ok':
        this.loggedIn = true;
        this.send({ type: 'quick_match' });
        break;
      case 'game_start':
        this.inGame = true;
        this.color = m.yourColor;
        this.maybeMove(m);
        break;
      case 'moved':
        if (m.color === this.color && this.pending) {
          stats.lat.push(performance.now() - this.pending);
          this.pending = null;
          stats.moves++;
        }
        this.maybeMove(m);
        break;
      case 'game_over':
        this.inGame = false;
        if (this.color === 1) stats.games++;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.send({ type: 'rematch' }), 500);
        break;
      case 'player_left':
        // Opponent left: wait for a new opponent in the same room (the server starts automatically)
        this.inGame = false;
        break;
      case 'error':
        stats.errors[m.code] = (stats.errors[m.code] ?? 0) + 1;
        break;
    }
  }

  maybeMove(s) {
    if (!s.legalMoves?.length) return;
    const moves = s.legalMoves;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const [x, y] = moves[Math.floor(Math.random() * moves.length)];
      this.pending = performance.now();
      this.send({ type: 'move', x, y });
    }, THINK_MIN + Math.random() * (THINK_MAX - THINK_MIN));
  }
}

function pct(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))];
}

const t0 = Date.now();
let lastMoves = 0;
let lastT = Date.now();
function report(label = '') {
  const now = Date.now();
  const lat = stats.lat.sort((a, b) => a - b);
  const mps = ((stats.moves - lastMoves) * 1000) / (now - lastT);
  lastMoves = stats.moves;
  lastT = now;
  const f = (n) => n.toFixed(0).padStart(4);
  console.log(
    `${String(Math.round((now - t0) / 1000)).padStart(4)}s ${label.padEnd(10)} ` +
      `conn ${String(bots.filter((b) => b.connected).length).padStart(5)}  ` +
      `login ${String(bots.filter((b) => b.loggedIn).length).padStart(5)}  ` +
      `inGame ${String(bots.filter((b) => b.inGame).length).padStart(5)}  ` +
      `moves/s ${mps.toFixed(0).padStart(4)}  ` +
      `lat ms p50 ${f(pct(lat, 50))} p95 ${f(pct(lat, 95))} p99 ${f(pct(lat, 99))} max ${f(lat.at(-1) ?? 0)}  ` +
      `games ${stats.games}  connFail ${stats.connectFail}  dropped ${stats.closedUnexpected}` +
      (Object.keys(stats.errors).length ? `  errors ${JSON.stringify(stats.errors)}` : ''),
  );
  stats.lat = [];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let stageLabel = '';
const timer = setInterval(() => report(stageLabel), 5000);

console.log(`target ${HOST}:${PORT}  stages ${opt.stages}  rate ${RATE}/s  think ${THINK_MIN}-${THINK_MAX}ms`);
for (const [target, hold] of STAGES) {
  stageLabel = `ramp→${target}`;
  while (bots.length < target) {
    const n = Math.min(Math.ceil(RATE / 10), target - bots.length);
    for (let i = 0; i < n; i++) bots.push(new Bot());
    await sleep(100);
  }
  stageLabel = `hold ${target}`;
  await sleep(hold * 1000);
}
clearInterval(timer);
report('end');
stopping = true;
for (const b of bots) b.sock.destroy();
console.log('done');
setTimeout(() => process.exit(0), 500);
