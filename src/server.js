import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { encode, FrameDecoder } from './protocol.js';
import { OthelloGame, BLACK, WHITE, opponentOf } from './othello.js';
import { chooseMove, LEVELS } from './ai.js';

// Flash Player(브라우저)용 소켓 정책 요청. AIR 데스크톱/모바일은 보내지 않지만 들어오면 응답해 준다.
const POLICY_REQUEST = '<policy-file-request/>';
const POLICY_XML =
  '<?xml version="1.0"?><cross-domain-policy>' +
  '<allow-access-from domain="*" to-ports="*"/></cross-domain-policy>\0';

const colorName = (c) => (c === BLACK ? 'black' : c === WHITE ? 'white' : 'draw');

let nextPlayerId = 1;
let nextRoomId = 1;

/**
 * 로그인한 사용자. 소켓이 끊겨도 대국 중이면 유예시간 동안 살아 있고,
 * 같은 token으로 reconnect 하면 새 소켓이 이 객체에 다시 붙는다.
 */
class Player {
  constructor(name) {
    this.id = nextPlayerId++;
    this.name = name;
    this.token = crypto.randomBytes(16).toString('hex');
    this.socket = null;
    this.room = null;
    this.graceTimer = null; // 재접속 유예 타이머
    this.graceDeadline = 0; // 재접속 유예가 끝나는 시각(ms)
    this.ip = null;
    this.loginAt = Date.now();
  }

  attach(socket) {
    this.socket = socket;
    this.ip = (socket.remoteAddress || '').replace(/^::ffff:/, '');
  }

  get connected() {
    return !!this.socket && !this.socket.destroyed;
  }

  send(type, data = {}) {
    if (this.connected) this.socket.write(encode({ type, ...data }));
  }

  error(code, message) {
    this.send('error', { code, message });
  }

  info() {
    return { id: this.id, name: this.name };
  }
}

/**
 * Computer opponent. Has the same interface as Player (send/info/connected) and plays through the server's
 * move handler like a person would. It looks at the game_start/moved messages it receives and moves on its turn.
 */
class AiPlayer {
  constructor(server, level) {
    this.id = nextPlayerId++;
    this.isAi = true;
    this.level = level;
    this.name = '컴퓨터';
    this.server = server;
    this.room = null;
    this.timer = null;
  }

  get connected() {
    return true;
  }

  info() {
    return { id: this.id, name: this.name, ai: true, level: this.level };
  }

  error() {}

  send(type, data) {
    if (type === 'game_start' || type === 'moved' || type === 'player_reconnected') {
      this.think();
    } else if (type === 'rematch_requested' && data.player.id !== this.id) {
      // The person asked for a rematch: accept right away
      setTimeout(() => {
        if (this.room?.game?.over) this.server.handlers.rematch.call(this.server, this, {});
      }, 300);
    }
  }

  think() {
    clearTimeout(this.timer);
    const room = this.room;
    if (!room?.playing || room.game.turn !== room.colors.get(this)) return;
    this.timer = setTimeout(() => {
      const r = this.room;
      const color = r?.colors.get(this);
      // While the opponent is disconnected, wait for them to come back (resumes on player_reconnected)
      if (!r?.playing || r.game.turn !== color || !r.allConnected) return;
      const m = chooseMove(r.game.board, color, this.level);
      if (m) this.server.handlers.move.call(this.server, this, { x: m[0], y: m[1] });
    }, this.server.aiThinkDelay());
    this.timer.unref?.();
  }

  dispose() {
    clearTimeout(this.timer);
    this.room = null;
  }
}

class Room {
  constructor(id, title, turnMs) {
    this.id = id;
    this.title = title;
    this.turnMs = turnMs;
    this.players = []; // 최대 2명
    this.colors = new Map(); // player -> BLACK/WHITE
    this.game = null;
    this.result = null; // 마지막 game_over 데이터
    this.rematch = new Set();

    // 착수 시계: 두 사람이 모두 접속해 있을 때만 흐른다
    this.turnTimer = null;
    this.turnDeadline = 0; // 시계가 흐르는 중일 때 마감 시각(ms)
    this.turnRemaining = 0; // 시계가 멈춰 있을 때 남은 시간(ms)
    this.onTurnTimeout = null; // 서버가 채워 넣는다
    this.log = () => {}; // 서버가 채워 넣는다
  }

  get playing() {
    return !!this.game && !this.game.over;
  }

  get status() {
    if (this.playing) return 'playing';
    return this.players.length >= 2 ? 'full' : 'waiting';
  }

  summary() {
    return {
      roomId: this.id,
      title: this.title,
      status: this.status,
      players: this.players.map((p) => ({ ...p.info(), connected: p.connected })),
    };
  }

  broadcast(type, data) {
    for (const p of this.players) p.send(type, data);
  }

  playerOf(color) {
    for (const [p, c] of this.colors) if (c === color) return p;
    return null;
  }

  // ---------- 착수 시계 ----------

  get allConnected() {
    return this.players.length === 2 && this.players.every((p) => p.connected);
  }

  turnTimeLeft() {
    if (!this.playing) return 0;
    if (this.turnTimer) return Math.max(0, this.turnDeadline - Date.now());
    return this.turnRemaining;
  }

  /** 새 턴 시작: 남은 시간을 가득 채우고, 둘 다 접속 중이면 시계를 돌린다. */
  resetClock() {
    this.stopClock();
    this.turnRemaining = this.turnMs;
    this.resumeClock();
  }

  resumeClock() {
    if (this.turnTimer || !this.playing || !this.allConnected) return;
    this.turnDeadline = Date.now() + this.turnRemaining;
    this.turnTimer = setTimeout(() => {
      this.turnTimer = null;
      this.onTurnTimeout?.(this);
    }, this.turnRemaining);
    this.turnTimer.unref?.(); // 게임 타이머는 프로세스를 붙잡지 않는다(서버 소켓이 붙잡는다)
  }

  pauseClock() {
    if (!this.turnTimer) return;
    this.turnRemaining = Math.max(0, this.turnDeadline - Date.now());
    clearTimeout(this.turnTimer);
    this.turnTimer = null;
  }

  stopClock() {
    clearTimeout(this.turnTimer);
    this.turnTimer = null;
  }

  // ---------- 상태 ----------

  stateFor(player) {
    const g = this.game;
    return {
      board: g.board,
      turn: g.over ? 0 : g.turn,
      yourColor: this.colors.get(player),
      legalMoves: !g.over && this.colors.get(player) === g.turn ? g.legalMoves() : [],
      score: g.score(),
      lastMove: g.lastMove,
      turnTimeLeft: this.turnTimeLeft(), // ms. 상대가 끊겨서 시계가 멈춰 있으면 줄지 않는다
      clockRunning: !!this.turnTimer,
    };
  }

  /** 2명이 모이면 대국 시작. swap=true면 흑백을 바꾼다(재대국). */
  start(swap = false) {
    const [a, b] = this.players;
    if (swap && this.colors.size === 2) {
      const ca = this.colors.get(a);
      this.colors.set(a, opponentOf(ca));
      this.colors.set(b, ca);
    } else {
      // 먼저 들어온 사람이 흑
      this.colors.set(a, BLACK);
      this.colors.set(b, WHITE);
    }
    this.game = new OthelloGame();
    this.result = null;
    this.rematch.clear();
    this.resetClock();
    const players = {
      black: this.playerOf(BLACK).info(),
      white: this.playerOf(WHITE).info(),
    };
    this.log(`[start] room ${this.id} black=${players.black.name} white=${players.white.name}`);
    for (const p of this.players) {
      p.send('game_start', { roomId: this.id, players, timeLimit: this.turnMs, ...this.stateFor(p) });
    }
  }

  finish(winnerColor, reason) {
    this.stopClock();
    this.game.over = true;
    this.result = {
      winner: winnerColor, // 1=흑, 2=백, 0=무승부
      winnerName: colorName(winnerColor),
      reason, // 'normal' | 'resign' | 'disconnect' | 'timeout'
      score: this.game.score(),
    };
    this.log(
      `[over] room ${this.id} winner=${this.result.winnerName} reason=${reason} ` +
        `${this.result.score.black}:${this.result.score.white} moves=${this.game.moveCount}`,
    );
    this.broadcast('game_over', this.result);
  }

  /** 관리용 상태 조회 */
  snapshot() {
    const g = this.game;
    const name = (c) => this.playerOf(c)?.name ?? null;
    return {
      id: this.id,
      title: this.title,
      status: this.status,
      players: this.players.map((p) => p.name),
      game: g
        ? {
            over: g.over,
            black: name(BLACK),
            white: name(WHITE),
            score: g.score(),
            moves: g.moveCount,
            turn: g.over ? 0 : g.turn,
            turnTimeLeft: this.turnTimeLeft(),
            clockRunning: !!this.turnTimer,
            result: this.result,
          }
        : null,
    };
  }
}

export class OthelloServer {
  /**
   * @param {object} opts
   * @param {number} [opts.turnSeconds=30]      한 수당 제한시간
   * @param {number} [opts.reconnectSeconds=30] 대국 중 끊겼을 때 재접속을 기다리는 시간
   */
  /**
   * @param {number[]} [opts.aiThinkMs=[500,1300]] how long the AI "thinks" before each move (ms, min/max)
   * @param {number} [opts.loginTimeoutMs=10000]  close connections that have not logged in after this long
   * @param {number} [opts.maxConnectionsPerIp=50] simultaneous connections per IP (mobile carrier NAT shares IPs, so keep it generous)
   * @param {number} [opts.maxMessagesPerSecond=30] messages per connection per second; above this the connection is cut
   * @param {number} [opts.maxConnections=4000]  total connections (below the open-file limit of 4096)
   */
  constructor({
    log = console.log,
    turnSeconds = 30,
    reconnectSeconds = 30,
    adminPort = null,
    aiThinkMs = [500, 1300],
    loginTimeoutMs = 10_000,
    maxConnectionsPerIp = 50,
    maxMessagesPerSecond = 30,
    maxConnections = 4000,
  } = {}) {
    this.aiThinkMs = aiThinkMs;
    this.loginTimeoutMs = loginTimeoutMs;
    this.maxConnectionsPerIp = maxConnectionsPerIp;
    this.maxMessagesPerSecond = maxMessagesPerSecond;
    this.connectionsPerIp = new Map(); // ip -> number of connections
    this.log = log;
    this.startedAt = Date.now();
    this.adminPort = adminPort;
    this.admin = null;
    this.turnMs = Math.round(turnSeconds * 1000);
    this.reconnectMs = Math.round(reconnectSeconds * 1000);
    this.sockets = new Set();
    this.sessions = new Map(); // token -> Player
    this.rooms = new Map();
    this.waitingQuick = null; // 빠른 대전 대기 방
    this.server = net.createServer((socket) => this.onConnection(socket));
    // Past the total limit Node refuses new connections itself (protects the process's open-file limit)
    this.server.maxConnections = maxConnections;
    this.maxConnections = maxConnections;
    this.tlsServer = null;
  }

  /**
   * Opens an encrypted (TLS) port as well. Same protocol and same game as the plain port; only the transport is encrypted.
   * @param {{cert: string|Buffer, key: string|Buffer}} creds  PEM (cert is the server certificate followed by the intermediate chain)
   */
  async listenTls(port, host, creds) {
    this.tlsServer = tls.createServer(
      { ...creds, minVersion: 'TLSv1.2', handshakeTimeout: 10_000 },
      (socket) => this.onConnection(socket),
    );
    this.tlsServer.maxConnections = this.maxConnections;
    this.tlsServer.on('tlsClientError', (err, socket) => {
      this.log(`[tls] handshake failed ${(socket.remoteAddress || '').replace(/^::ffff:/, '')} ${err.code ?? err.message}`);
    });
    await new Promise((resolve) => this.tlsServer.listen(port, host, resolve));
    return this.tlsServer.address();
  }

  /** Swaps in a renewed certificate. Existing connections keep going; new connections get the new certificate. */
  reloadTls(creds) {
    this.tlsServer?.setSecureContext({ ...creds, minVersion: 'TLSv1.2' });
  }

  async listen(port = 9000, host = '0.0.0.0') {
    await new Promise((resolve) => this.server.listen(port, host, resolve));
    if (this.adminPort != null) {
      // 상태 조회용. 서버 안(127.0.0.1)에서만 접속된다. 연결하면 JSON 한 줄을 주고 끊는다.
      this.admin = net.createServer((s) => {
        s.on('error', () => {});
        s.end(JSON.stringify(this.snapshot()) + '\n');
      });
      await new Promise((resolve) => this.admin.listen(this.adminPort, '127.0.0.1', resolve));
    }
    return this.server.address();
  }

  get adminAddress() {
    return this.admin?.address() ?? null;
  }

  aiThinkDelay() {
    const [min, max] = this.aiThinkMs;
    return min + Math.random() * (max - min);
  }

  close() {
    for (const room of this.rooms.values()) {
      room.stopClock();
      for (const p of room.players) if (p.isAi) p.dispose();
    }
    for (const p of this.sessions.values()) clearTimeout(p.graceTimer);
    for (const s of this.sockets) s.destroy();
    const closing = [new Promise((resolve) => this.server.close(() => resolve()))];
    if (this.admin) closing.push(new Promise((resolve) => this.admin.close(() => resolve())));
    if (this.tlsServer) closing.push(new Promise((resolve) => this.tlsServer.close(() => resolve())));
    return Promise.all(closing);
  }

  /** 접속자·방·대국 현황 */
  snapshot() {
    const now = Date.now();
    const players = [...this.sessions.values()].map((p) => ({
      id: p.id,
      name: p.name,
      ip: p.ip,
      loginAt: p.loginAt,
      connected: p.connected,
      reconnectLeft: p.connected ? 0 : Math.max(0, p.graceDeadline - now),
      room: p.room ? { id: p.room.id, title: p.room.title } : null,
      color: p.room?.colors.has(p) ? (p.room.colors.get(p) === BLACK ? 'black' : 'white') : null,
    }));
    return {
      now,
      startedAt: this.startedAt,
      connections: this.sockets.size, // 로그인 전 소켓 포함
      players,
      rooms: [...this.rooms.values()].map((r) => r.snapshot()),
    };
  }

  newRoom(title) {
    const room = new Room(nextRoomId++, title, this.turnMs);
    room.log = this.log;
    room.onTurnTimeout = (r) => {
      this.log(`[timeout] room ${r.id}`);
      r.finish(opponentOf(r.game.turn), 'timeout');
    };
    this.rooms.set(room.id, room);
    return room;
  }

  // ---------- 연결 ----------

  onConnection(socket) {
    let conn = null;
    socket.on('error', (err) => this.log(`[err] ${conn?.player?.name ?? '-'} ${err.message}`));
    const ip = (socket.remoteAddress || '').replace(/^::ffff:/, '');

    // Per-IP connection cap
    const count = (this.connectionsPerIp.get(ip) ?? 0) + 1;
    if (count > this.maxConnectionsPerIp) {
      this.log(`[deny] ${ip} too many connections (${count - 1})`);
      socket.end(encode({ type: 'error', code: 'TOO_MANY_CONNECTIONS', message: 'Too many connections' }));
      socket.destroy();
      return;
    }
    this.connectionsPerIp.set(ip, count);

    socket.setNoDelay(true);
    socket.setKeepAlive(true, 10_000);
    this.sockets.add(socket);
    conn = { socket, ip, decoder: new FrameDecoder(), player: null, windowStart: Date.now(), windowCount: 0 };
    this.log(`[conn] ${ip}:${socket.remotePort}${socket.encrypted ? ' tls' : ''}`);

    // Cut connections that have not logged in within the time limit
    const loginTimer = setTimeout(() => {
      if (!conn.player && !socket.destroyed) {
        this.log(`[deny] ${ip} login timeout`);
        socket.destroy();
      }
    }, this.loginTimeoutMs);
    loginTimer.unref?.();

    let first = true;
    socket.on('data', (chunk) => {
      if (first) {
        first = false;
        if (chunk.toString('utf8', 0, POLICY_REQUEST.length) === POLICY_REQUEST) {
          socket.end(POLICY_XML);
          return;
        }
      }
      let messages;
      try {
        messages = conn.decoder.push(chunk);
      } catch {
        socket.write(encode({ type: 'error', code: 'BAD_PACKET', message: 'JSON 파싱 실패' }));
        socket.destroy();
        return;
      }
      for (const msg of messages) {
        if (socket.destroyed) return;
        // Message rate limit (per connection, 1-second window)
        const now = Date.now();
        if (now - conn.windowStart >= 1000) {
          conn.windowStart = now;
          conn.windowCount = 0;
        }
        if (++conn.windowCount > this.maxMessagesPerSecond) {
          this.log(`[deny] ${ip} ${conn.player?.name ?? '-'} too many messages`);
          socket.end(encode({ type: 'error', code: 'RATE_LIMITED', message: 'Too many messages' }));
          socket.destroy();
          return;
        }
        try {
          this.handle(conn, msg);
        } catch (err) {
          // A bug in handling one message must not take the whole server down
          this.log(`[err] handler ${conn.player?.name ?? '-'} type=${String(msg?.type).slice(0, 30)} ${err.stack ?? err}`);
          socket.write(encode({ type: 'error', code: 'INTERNAL', message: 'Server error' }));
        }
      }
    });
    socket.on('close', () => {
      clearTimeout(loginTimer);
      const n = (this.connectionsPerIp.get(ip) ?? 1) - 1;
      if (n > 0) this.connectionsPerIp.set(ip, n);
      else this.connectionsPerIp.delete(ip);
      this.sockets.delete(socket);
      // 이미 다른 소켓으로 재접속해서 갈아탔다면 무시
      if (conn.player && conn.player.socket === socket) this.onDisconnect(conn.player);
    });
  }

  onDisconnect(player) {
    player.socket = null;
    const room = player.room;
    this.log(`[disc] #${player.id} ${player.name}`);

    if (room?.playing) {
      // 대국 중이면 바로 기권시키지 않고 재접속을 기다린다
      room.pauseClock();
      player.graceDeadline = Date.now() + this.reconnectMs;
      room.broadcast('player_disconnected', { player: player.info(), reconnectTimeLimit: this.reconnectMs });
      player.graceTimer = setTimeout(() => {
        player.graceTimer = null;
        this.log(`[gone] #${player.id} ${player.name}`);
        this.dropPlayer(player, 'disconnect');
      }, this.reconnectMs);
      player.graceTimer.unref?.();
    } else {
      this.dropPlayer(player, 'disconnect');
    }
  }

  /** 세션을 완전히 끝낸다(재접속 불가). */
  dropPlayer(player, reason) {
    clearTimeout(player.graceTimer);
    player.graceTimer = null;
    this.sessions.delete(player.token);
    this.leaveRoom(player, reason);
  }

  // ---------- 메시지 처리 ----------

  handle(conn, msg) {
    if (!msg || typeof msg.type !== 'string') {
      conn.socket.write(encode({ type: 'error', code: 'BAD_PACKET', message: 'type 필드가 없습니다' }));
      return;
    }
    if (msg.type === 'ping') {
      conn.socket.write(encode({ type: 'pong', t: msg.t }));
      return;
    }
    if (msg.type === 'login' || msg.type === 'reconnect') {
      if (conn.player) {
        conn.socket.write(encode({ type: 'error', code: 'ALREADY_LOGGED_IN', message: '이미 로그인했습니다' }));
        return;
      }
      if (msg.type === 'login') this.login(conn, msg);
      else this.reconnect(conn, msg);
      return;
    }
    const player = conn.player;
    if (!player) {
      conn.socket.write(encode({ type: 'error', code: 'NOT_LOGGED_IN', message: '먼저 login 하세요' }));
      return;
    }
    // Only the handlers defined here (so names like __proto__ or toString that come from Object.prototype are rejected)
    const handler = Object.hasOwn(this.handlers, msg.type) ? this.handlers[msg.type] : null;
    if (typeof handler !== 'function') {
      player.error('UNKNOWN_TYPE', `알 수 없는 type: ${String(msg.type).slice(0, 30)}`);
      return;
    }
    handler.call(this, player, msg);
  }

  login(conn, { name }) {
    name = typeof name === 'string' ? name.trim().slice(0, 20) : '';
    if (!name) {
      conn.socket.write(encode({ type: 'error', code: 'BAD_NAME', message: '이름이 비어 있습니다' }));
      return;
    }
    const player = new Player(name);
    player.attach(conn.socket);
    conn.player = player;
    this.sessions.set(player.token, player);
    this.log(`[login] #${player.id} ${name} ${player.ip}`);
    player.send('login_ok', { playerId: player.id, name, token: player.token });
  }

  reconnect(conn, { token }) {
    const player = typeof token === 'string' ? this.sessions.get(token) : null;
    if (!player) {
      conn.socket.write(
        encode({ type: 'error', code: 'BAD_TOKEN', message: '만료되었거나 없는 세션입니다. 다시 login 하세요' }),
      );
      return;
    }
    // 서버가 아직 끊김을 모르는 이전 소켓이 있으면 정리(새 소켓이 우선)
    const old = player.socket;
    clearTimeout(player.graceTimer);
    player.graceTimer = null;
    player.attach(conn.socket);
    conn.player = player;
    if (old && old !== conn.socket) old.destroy();
    this.log(`[reconn] #${player.id} ${player.name}`);

    const room = player.room;
    const data = { playerId: player.id, name: player.name, token: player.token, room: null };
    if (room) {
      room.resumeClock();
      data.room = room.summary();
      if (room.game) {
        const p = { black: room.playerOf(BLACK)?.info(), white: room.playerOf(WHITE)?.info() };
        data.game = { players: p, timeLimit: room.turnMs, result: room.result, ...room.stateFor(player) };
      }
      for (const other of room.players) {
        if (other !== player) {
          other.send('player_reconnected', {
            player: player.info(),
            turnTimeLeft: room.turnTimeLeft(),
            clockRunning: !!room.turnTimer,
          });
        }
      }
    }
    player.send('reconnect_ok', data);
  }

  handlers = {
    room_list(player) {
      // AI rooms are private, so they are not listed
      const rooms = [...this.rooms.values()].filter((r) => !r.players.some((p) => p.isAi));
      player.send('room_list', { rooms: rooms.map((r) => r.summary()) });
    },

    room_create(player, { title }) {
      if (player.room) return player.error('ALREADY_IN_ROOM', '이미 방에 있습니다');
      title = typeof title === 'string' && title.trim() ? title.trim().slice(0, 30) : `${player.name}의 방`;
      this.joinRoom(player, this.newRoom(title));
    },

    room_join(player, { roomId }) {
      if (player.room) return player.error('ALREADY_IN_ROOM', '이미 방에 있습니다');
      const room = this.rooms.get(roomId);
      if (!room) return player.error('NO_ROOM', '방이 없습니다');
      if (room.players.length >= 2) return player.error('ROOM_FULL', '방이 가득 찼습니다');
      this.joinRoom(player, room);
    },

    quick_match(player) {
      if (player.room) return player.error('ALREADY_IN_ROOM', '이미 방에 있습니다');
      const w = this.waitingQuick;
      if (w && this.rooms.has(w.id) && w.players.length === 1) {
        this.waitingQuick = null;
        this.joinRoom(player, w);
      } else {
        const room = this.newRoom('빠른 대전');
        this.waitingQuick = room;
        this.joinRoom(player, room);
      }
    },

    /** Play the AI. From the lobby it creates a new room; in a room with no opponent yet, it brings the AI into that room. */
    play_ai(player, { level }) {
      level = Object.hasOwn(LEVELS, level) ? level : 'normal';
      let room = player.room;
      if (room) {
        if (room.players.length !== 1 || room.playing) {
          return player.error('CANNOT_ADD_AI', 'You can only play the AI in a room that is waiting for an opponent');
        }
      } else {
        room = this.newRoom('AI 대전');
        this.joinRoom(player, room);
      }
      if (this.waitingQuick === room) this.waitingQuick = null;
      this.joinRoom(new AiPlayer(this, level), room);
    },

    room_leave(player) {
      if (!player.room) return player.error('NOT_IN_ROOM', '방에 있지 않습니다');
      this.leaveRoom(player, 'leave');
      player.send('room_left', {});
    },

    move(player, { x, y }) {
      const room = player.room;
      if (!room || !room.game) return player.error('NO_GAME', '진행 중인 대국이 없습니다');
      const color = room.colors.get(player);
      const result = room.game.play(color, x, y);
      if (!result.ok) return player.error(result.reason, '둘 수 없는 자리입니다');

      if (!result.over) room.resetClock(); // 다음 턴 시계 (상대가 끊겨 있으면 멈춘 채로 가득 참)
      for (const p of room.players) {
        p.send('moved', {
          color,
          x,
          y,
          flips: result.flips,
          passed: result.passed, // 패스한 색(1/2) 또는 null
          ...room.stateFor(p),
        });
      }
      if (result.over) room.finish(room.game.winner(), 'normal');
    },

    resign(player) {
      const room = player.room;
      if (!room?.playing) return player.error('NO_GAME', '진행 중인 대국이 없습니다');
      room.finish(opponentOf(room.colors.get(player)), 'resign');
    },

    rematch(player) {
      const room = player.room;
      if (!room || !room.game || !room.game.over) return player.error('NO_FINISHED_GAME', '끝난 대국이 없습니다');
      if (room.players.length < 2) return player.error('NO_OPPONENT', '상대가 없습니다');
      room.rematch.add(player);
      if (room.rematch.size === 2) room.start(true);
      else room.broadcast('rematch_requested', { player: player.info() });
    },

    chat(player, { text }) {
      if (!player.room) return player.error('NOT_IN_ROOM', '방에 있지 않습니다');
      text = typeof text === 'string' ? text.slice(0, 200) : '';
      if (!text) return;
      player.room.broadcast('chat', { from: player.info(), text });
    },
  };

  // ---------- 방 입퇴장 ----------

  joinRoom(player, room) {
    this.log(`[join] #${player.id} ${player.name} -> room ${room.id} "${room.title}"`);
    room.players.push(player);
    player.room = room;
    player.send('room_joined', room.summary());
    for (const p of room.players) if (p !== player) p.send('player_joined', { player: player.info() });
    if (room.players.length === 2) room.start();
  }

  leaveRoom(player, reason) {
    const room = player.room;
    if (!room) return;
    player.room = null;
    this.log(`[leave] #${player.id} ${player.name} <- room ${room.id} (${reason})`);

    // 대국 중 이탈 = 패배
    if (room.playing && room.colors.has(player)) {
      room.finish(opponentOf(room.colors.get(player)), reason === 'disconnect' ? 'disconnect' : 'resign');
    }

    room.stopClock();
    room.players = room.players.filter((p) => p !== player);
    room.colors.delete(player);
    room.rematch.clear();
    room.game = null;
    room.result = null;

    // If only the AI is left, clear the room too
    if (room.players.every((p) => p.isAi)) {
      for (const p of room.players) p.dispose();
      room.players = [];
    }

    if (room.players.length === 0) {
      this.rooms.delete(room.id);
      if (this.waitingQuick === room) this.waitingQuick = null;
    } else {
      room.broadcast('player_left', { player: player.info(), reason });
      // 남은 사람이 끊긴 채 유예 중이라면, 더 기다릴 대국이 없으므로 바로 정리
      for (const p of room.players) if (!p.connected) this.dropPlayer(p, 'disconnect');
    }
  }
}
