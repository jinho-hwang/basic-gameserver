// Prints the running server's players, rooms and games.
//   node src/status.js            one-off table
//   node src/status.js --watch    refresh every 2 seconds (Ctrl+C to quit)
//   node src/status.js --json     raw JSON
// Reads from the server's status port (127.0.0.1:ADMIN_PORT, default 9001).
import net from 'node:net';

const port = Number(process.env.ADMIN_PORT ?? 9001);
const args = new Set(process.argv.slice(2));

function fetchStatus() {
  return new Promise((resolve, reject) => {
    const sock = net.connect(port, '127.0.0.1');
    let buf = '';
    sock.setEncoding('utf8');
    sock.setTimeout(3000, () => sock.destroy(new Error('timeout')));
    sock.on('data', (d) => (buf += d));
    sock.on('end', () => {
      try {
        resolve(JSON.parse(buf));
      } catch (e) {
        reject(e);
      }
    });
    sock.on('error', reject);
  });
}

// ---------- Formatting ----------

/** Display width in a terminal (Korean and other wide characters count as 2) */
function width(s) {
  let w = 0;
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    const wide =
      (c >= 0x1100 && c <= 0x115f) ||
      (c >= 0x2e80 && c <= 0xa4cf) ||
      (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) ||
      (c >= 0xfe30 && c <= 0xfe4f) ||
      (c >= 0xff00 && c <= 0xff60) ||
      (c >= 0xffe0 && c <= 0xffe6);
    w += wide ? 2 : 1;
  }
  return w;
}

function table(headers, rows) {
  const all = [headers, ...rows].map((r) => r.map((c) => String(c ?? '')));
  const widths = headers.map((_, i) => Math.max(...all.map((r) => width(r[i]))));
  const line = (r) => r.map((c, i) => c + ' '.repeat(widths[i] - width(c))).join('  ').trimEnd();
  return [line(all[0]), widths.map((w) => '-'.repeat(w)).join('  '), ...all.slice(1).map(line)].join('\n');
}

function duration(ms) {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

function clock(t) {
  const d = new Date(t);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
}

function render(st) {
  const out = [];
  const waiting = st.players.filter((p) => !p.connected).length;
  const playing = st.rooms.filter((r) => r.status === 'playing').length;
  out.push(
    `Othello server  ${clock(st.now)}  |  up ${duration(st.now - st.startedAt)}  |  ` +
      `connections ${st.connections}  |  players ${st.players.length}` +
      (waiting ? ` (${waiting} reconnecting)` : '') +
      `  |  rooms ${st.rooms.length} (${playing} playing)`,
  );

  out.push('', 'PLAYERS');
  if (st.players.length === 0) {
    out.push('  (none)');
  } else {
    out.push(
      table(
        ['ID', 'NAME', 'IP', 'LOGIN', 'STATE', 'ROOM'],
        st.players.map((p) => [
          p.id,
          p.name,
          p.ip,
          `${clock(p.loginAt)} (${duration(st.now - p.loginAt)})`,
          p.connected ? 'online' : `reconnecting ${Math.ceil(p.reconnectLeft / 1000)}s`,
          p.room ? `#${p.room.id} ${p.room.title}${p.color ? ` (${p.color})` : ''}` : 'lobby',
        ]),
      ),
    );
  }

  out.push('', 'ROOMS');
  if (st.rooms.length === 0) {
    out.push('  (none)');
  } else {
    out.push(
      table(
        ['ID', 'TITLE', 'STATUS', 'BLACK', 'WHITE', 'SCORE', 'MOVES', 'TURN'],
        st.rooms.map((r) => {
          const g = r.game;
          if (!g) return [r.id, r.title, r.status, r.players.join(', '), '', '', '', ''];
          let turn = '';
          if (g.over) turn = g.result ? `over: ${g.result.winnerName} (${g.result.reason})` : 'over';
          else turn = `${g.turn === 1 ? 'black' : 'white'} ${Math.ceil(g.turnTimeLeft / 1000)}s${g.clockRunning ? '' : ' (paused)'}`;
          return [r.id, r.title, r.status, g.black, g.white, `${g.score.black}:${g.score.white}`, g.moves, turn];
        }),
      ),
    );
  }
  return out.join('\n');
}

async function once() {
  const st = await fetchStatus();
  return args.has('--json') ? JSON.stringify(st, null, 2) : render(st);
}

try {
  if (args.has('--watch')) {
    for (;;) {
      let text;
      try {
        text = await once();
      } catch (e) {
        text = `Can't reach the server: ${e.message}`;
      }
      process.stdout.write('\x1b[2J\x1b[H' + text + '\n\n(refreshes every 2 seconds, Ctrl+C to quit)\n');
      await new Promise((r) => setTimeout(r, 2000));
    }
  } else {
    console.log(await once());
  }
} catch (e) {
  console.error(`Can't reach the server's status port (127.0.0.1:${port}): ${e.message}`);
  console.error('Check that the server is running: deploy/run.sh');
  process.exit(1);
}
