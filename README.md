# Othello Server

An Othello (Reversi) server that Adobe AIR clients reach over TCP (`flash.net.Socket`).
It needs Node.js 20 or newer and has no external dependencies.

> AIR client developers: start with the connection and data guide, [docs/CLIENT_MANUAL.md](docs/CLIENT_MANUAL.md) (Korean).

```powershell
npm start            # port 9000, 30s per move, 30s to reconnect
npm test
```

Environment variables: `PORT`, `HOST`, `TURN_SECONDS` (time limit per move), `RECONNECT_SECONDS` (how long to wait for a player who drops mid-game).

```powershell
$env:TURN_SECONDS=20; npm start
```

## Layout

| File | Role |
|---|---|
| `src/othello.js` | Game rules (legal moves, flips, passes, end of game) |
| `src/protocol.js` | Packet framing |
| `src/server.js` | Connections, lobby, rooms, games |
| `src/index.js` | Entry point |
| `deploy/` | Deploy to the Basic server (`deploy.sh`) and start/stop it on the server (`run.sh`) |
| `tools/loadtest.js` | Load test (many bots connect and play) |
| `client/` | AIR (AS3) game client. See [client/README.md](client/README.md) |

## Deployment (Basic server)

It runs on `117.52.74.208:9000`. From Git Bash on this PC:

```bash
./deploy/deploy.sh
```

This runs the tests, uploads `package.json`, `src/` and `deploy/run.sh` to `~/othello-server` on the server, and restarts it.

| Item | Location / setting |
|---|---|
| Account / key | `basic` / `~/.ssh/basic_deploy` (override with `DEPLOY_HOST`, `DEPLOY_KEY`) |
| Node | `~/.local/node` (v22, CentOS 7 compatible `glibc-217` build, no sudo needed) |
| Log | `~/othello-server/logs/server.log` (copied to `.1` and truncated past 10MB) |
| Auto start | crontab: `@reboot` on reboot, and every minute it restarts a dead process |
| Manual control | `~/othello-server/deploy/run.sh restart` / `stop` / `status` |

### Checking who is connected

```powershell
ssh -i ~/.ssh/basic_deploy basic@117.52.74.208 othello-server/deploy/run.sh status
```

Shows the logged-in players (nickname, IP, login time, room and color, and seconds left to reconnect if they dropped) and the rooms and games in progress (black/white, score, moves, whose turn and time left).

- Add `-t` to ssh and `--watch` to the end to refresh every 2 seconds (Ctrl+C to quit).
- `--json` gives the raw data.
- The data comes from a status port (`ADMIN_PORT`, default 9001) that only listens on 127.0.0.1 inside the server, so it can't be reached from outside.

To watch the log:

```bash
ssh -i ~/.ssh/basic_deploy basic@117.52.74.208 tail -f othello-server/logs/server.log
```

## TLS (encrypted connection)

- Besides the plain port (9000) the server also opens a TLS port (**9443**). The protocol and game are the same; only the transport is encrypted (TLS 1.2 or later).
- Address: `basic-games.com:9443`. The certificate is checked against the domain name, so connecting to the IP over TLS fails.
- On the host, `~/othello-server/server.env` (not in git; `run.sh` loads it at startup) sets:
  ```
  TLS_PORT=9443
  TLS_CERT=/home/data/ssl/2026/www_basic-games.com_cert.crt,/home/data/ssl/2026/www_basic-games.com_chain_cert.crt
  TLS_KEY=/home/data/ssl/2026/www_basic-games.com.key
  ```
  `TLS_CERT` lists the server certificate first, then the intermediate (chain) certificate, separated by a comma.
- **Certificate renewal:** if the files at the same path are replaced, the server picks them up within 10 minutes with no restart. If the path changes (for example `/2027/`), edit `server.env` and run `deploy/run.sh restart`.
- If the certificate fails to load, only the TLS port stays down; the plain port keeps running (look for `[tls]` in the log).
- The client (0.3.0 and later) connects with TLS by default. When old versions (plain 9000) are no longer in use, remove port 9000 from the firewall.

## Security limits

| Item | Default | Environment variable |
|---|---|---|
| Connection cut if not logged in within | 10 s | — |
| Simultaneous connections per IP | 50 (generous because mobile carrier NAT shares IPs) | `MAX_CONN_PER_IP` |
| Messages per connection per second | 30 (above this the connection is cut) | `MAX_MSG_PER_SEC` |
| Total connections | 4000 (below the open-file limit of 4096) | — |

- Only the handlers defined in the server are called, so a `type` such as `__proto__` cannot crash it.
- An exception while handling one message is caught and logged. The process keeps running, and so do the other games.
- Rejections show up in the log as `[deny]`. Exceptions that slip past these guards show up as `[fatal]`.

## Load test

```powershell
node tools/loadtest.js --host 117.52.74.208 --port 9000 --stages 1000:60,2000:60,3800:90
```

It ramps to each connection count at `--rate` per second (default 100) and holds for the given seconds. Each bot logs in, joins a quick match and plays random moves `--think` milliseconds apart (default 1000-3000), asking for a rematch after each game.
Every 5 seconds it prints connections, moves per second and move latency (from sending a move to receiving `moved`) p50/p95/p99.

The server process can have at most 4096 files open (no sudo), so do not push past about 4,000 connections.
The live server allows only 50 connections per IP, so to load-test from one PC, restart it temporarily with `MAX_CONN_PER_IP=5000 deploy/run.sh restart`, or test against a local server.

## Packet format

```
[uint16 big-endian length][UTF-8 JSON]
```

This matches AS3's `socket.writeUTF()` / `readUTF()` exactly.
Every message is a JSON object with a `type` field.

Coordinates: `x` = column (0–7, left to right), `y` = row (0–7, top to bottom). `board[y][x]`.
Square / color values: `0` = empty, `1` = black, `2` = white. Black moves first.

## Client → server

| type | Fields | Notes |
|---|---|---|
| `login` | `name` | Must come first. Answered with `login_ok` (includes `token`) |
| `reconnect` | `token` | Instead of `login` after a dropped connection. Answered with `reconnect_ok` or `error BAD_TOKEN` |
| `room_list` | | `room_list` |
| `room_create` | `title?` | Creates a room and joins it → `room_joined` |
| `room_join` | `roomId` | `room_joined`. The game starts as soon as a second player arrives |
| `quick_match` | | Joins a waiting quick-match room, or creates one |
| `play_ai` | `level?` (`easy`/`normal`/`hard`, default `normal`) | Play the computer. From the lobby it creates a new room; in a room where you wait alone, it brings the AI into that room |
| `room_leave` | | `room_left`. Leaving mid-game counts as a resignation |
| `move` | `x`, `y` | Places a stone |
| `resign` | | Resigns |
| `rematch` | | After a game ends, starts a new one (colors swapped) once both players send it |
| `chat` | `text` | In-room chat |
| `ping` | `t?` | `pong` (echoes `t`) |

## Server → client

| type | Fields |
|---|---|
| `login_ok` | `playerId`, `name`, `token` |
| `reconnect_ok` | `playerId`, `name`, `token`, `room` (null if not in a room), `game?` (`players`, `timeLimit`, `result`, + state fields) |
| `room_list` | `rooms: [{roomId, title, status, players}]` (status: `waiting`/`full`/`playing`) |
| `room_joined` | `roomId`, `title`, `status`, `players` |
| `player_joined` | `player: {id, name}` |
| `player_left` | `player`, `reason` (`leave`/`disconnect`) |
| `player_disconnected` | `player`, `reconnectTimeLimit` (ms). The opponent dropped mid-game; the clock pauses |
| `player_reconnected` | `player`, `turnTimeLeft`, `clockRunning`. The opponent is back; the clock runs again |
| `game_start` | `roomId`, `players: {black, white}` (`ai: true` if the opponent is the AI), `timeLimit` (ms per move), + state fields |
| `moved` | `color`, `x`, `y`, `flips: [[x,y]...]`, `passed` (color that passed, or null), + state fields |
| `game_over` | `winner` (1/2, 0 = draw), `winnerName`, `reason` (`normal`/`resign`/`disconnect`/`timeout`), `score` |
| `rematch_requested` | `player` |
| `chat` | `from: {id, name}`, `text` |
| `error` | `code`, `message` |
| `pong` | `t` |

**State fields** (included in `game_start` and `moved`, built per recipient):
`board` (8×8), `turn` (whose turn: 1/2, 0 when the game is over), `yourColor`,
`legalMoves` (squares this recipient can play now; empty if it is not their turn), `score: {black, white}`, `lastMove`,
`turnTimeLeft` (ms left on the current turn), `clockRunning` (false while the clock is paused because the opponent dropped)

The server handles passes on its own: when the opponent has no legal move, `moved.passed` holds the opponent's color and `turn` stays with the same player.

Error `code`s: `NOT_LOGGED_IN`, `ALREADY_LOGGED_IN`, `BAD_NAME`, `BAD_PACKET`, `UNKNOWN_TYPE`,
`BAD_TOKEN`, `CANNOT_ADD_AI`, `ALREADY_IN_ROOM`, `NOT_IN_ROOM`, `NO_ROOM`, `ROOM_FULL`, `NO_GAME`, `NO_FINISHED_GAME`, `NO_OPPONENT`,
`NOT_YOUR_TURN`, `OUT_OF_BOARD`, `OCCUPIED`, `ILLEGAL_MOVE`, `GAME_OVER`

## AI opponent

- The server runs the AI (`src/ai.js`) and puts it in the room as a player called "컴퓨터". To the client the opponent works like a person (`game_start`, `moved` and the other messages are the same).
- It searches with square weights (corners high, squares next to corners low) plus legal-move counts, using alpha-beta pruning. Lookahead: easy 1 move, normal 3, hard 5, and with 8 or fewer empty squares it searches to the end of the game.
- It waits 0.5–1.3 seconds before each move. When asked for a rematch it accepts at once. While the opponent is disconnected it waits instead of moving.
- AI rooms do not appear in the lobby room list. When the person leaves, the room is removed.
- In `game_start` and `player_joined`, the AI player carries `ai: true` and `level`.
- Client: the lobby "AI 대전" button opens a difficulty picker (쉬움/보통/어려움; the last choice is remembered), and after **15 seconds** alone in a waiting room it offers the same picker with "현재 대전상대가 없습니다. AI와 한판 하시겠습니까?"

## Turn time limit

- Every move gets `timeLimit` (default 30s). When it runs out, the player whose turn it is loses (`game_over reason: "timeout"`).
- The clock resets to full after each move (and after a pass).
- The server's timer is the authority. Clients count down from `turnTimeLeft` for display only.

## Reconnection

1. Keep the `token` from `login_ok`.
2. If the connection drops mid-game, the server does not end the game right away. It tells the opponent with `player_disconnected` and **pauses the clock**.
3. Within `RECONNECT_SECONDS`, open a new connection and send `{type:"reconnect", token}` to get `reconnect_ok` with the current board, whose turn it is and the time left.
4. If the player does not come back in time, they lose with `game_over reason: "disconnect"` and the token stops working.
5. Dropping while not in a game (lobby, waiting room) ends the session immediately. `reconnect` then returns `BAD_TOKEN`, so start again from `login`.
6. If the server has not yet noticed the old connection dropped, a `reconnect` on a new connection still works: the old connection is closed.

`client/src/othello/net/OthelloClient.as` does this automatically (retries every 2 seconds, up to 15 times).

## Example flow

```
A → login {name:"A"}            ← login_ok
A → quick_match                 ← room_joined (waiting)
B → login, quick_match          ← A,B: game_start (A=black, B=white)
A → move {x:3,y:2}              ← A,B: moved
(B drops)                       ← A: player_disconnected
B → reconnect {token}           ← B: reconnect_ok, A: player_reconnected
...                             ← A,B: game_over
```
