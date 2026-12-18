// Othello AI: positional weights + mobility, searched ahead with alpha-beta (negamax).
// The game state is the board array (board[y][x], 0 empty / 1 black / 2 white).
import { SIZE, EMPTY, opponentOf } from './othello.js';

// Square values: corners high, squares next to corners low (they give the corner away)
const WEIGHTS = [
  [100, -20, 10, 5, 5, 10, -20, 100],
  [-20, -50, -2, -2, -2, -2, -50, -20],
  [10, -2, 1, 1, 1, 1, -2, 10],
  [5, -2, 1, 0, 0, 1, -2, 5],
  [5, -2, 1, 0, 0, 1, -2, 5],
  [10, -2, 1, 1, 1, 1, -2, 10],
  [-20, -50, -2, -2, -2, -2, -50, -20],
  [100, -20, 10, 5, 5, 10, -20, 100],
];

const DIRS = [
  [-1, -1], [0, -1], [1, -1],
  [-1, 0], [1, 0],
  [-1, 1], [0, 1], [1, 1],
];

export const LEVELS = {
  easy: { depth: 1, noise: 40 }, // looks one move ahead, mistakes on purpose
  normal: { depth: 3, noise: 6 },
  hard: { depth: 5, noise: 0 },
};

function flips(board, x, y, color) {
  if (board[y][x] !== EMPTY) return null;
  const opp = opponentOf(color);
  let out = null;
  for (const [dx, dy] of DIRS) {
    let cx = x + dx;
    let cy = y + dy;
    let n = 0;
    while (cx >= 0 && cx < SIZE && cy >= 0 && cy < SIZE && board[cy][cx] === opp) {
      cx += dx;
      cy += dy;
      n++;
    }
    if (n > 0 && cx >= 0 && cx < SIZE && cy >= 0 && cy < SIZE && board[cy][cx] === color) {
      out ??= [];
      for (let i = 1; i <= n; i++) out.push(x + dx * i, y + dy * i);
    }
  }
  return out;
}

function moves(board, color) {
  const list = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const f = flips(board, x, y, color);
      if (f) list.push({ x, y, f });
    }
  }
  return list;
}

function apply(board, m, color) {
  board[m.y][m.x] = color;
  for (let i = 0; i < m.f.length; i += 2) board[m.f[i + 1]][m.f[i]] = color;
}

function undo(board, m, color) {
  board[m.y][m.x] = EMPTY;
  const opp = opponentOf(color);
  for (let i = 0; i < m.f.length; i += 2) board[m.f[i + 1]][m.f[i]] = opp;
}

function discDiff(board, color) {
  let d = 0;
  for (const row of board) for (const c of row) if (c === color) d++;
  else if (c !== EMPTY) d--;
  return d;
}

function evaluate(board, color, myMoves, oppMoves) {
  const opp = opponentOf(color);
  let pos = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const c = board[y][x];
      if (c === color) pos += WEIGHTS[y][x];
      else if (c === opp) pos -= WEIGHTS[y][x];
    }
  }
  return pos + 8 * (myMoves - oppMoves);
}

function negamax(board, color, depth, alpha, beta, passed) {
  const my = moves(board, color);
  if (my.length === 0) {
    const oppList = moves(board, opponentOf(color));
    if (oppList.length === 0 || passed) return 10000 * Math.sign(discDiff(board, color)) + discDiff(board, color); // end of game
    return -negamax(board, opponentOf(color), depth, -beta, -alpha, true); // pass
  }
  if (depth === 0) return evaluate(board, color, my.length, moves(board, opponentOf(color)).length);
  // Try corners first so alpha-beta prunes more
  my.sort((a, b) => WEIGHTS[b.y][b.x] - WEIGHTS[a.y][a.x]);
  let best = -Infinity;
  for (const m of my) {
    apply(board, m, color);
    const v = -negamax(board, opponentOf(color), depth - 1, -beta, -alpha, false);
    undo(board, m, color);
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best;
}

/**
 * Picks the move for color. Returns [x, y], or null if there is no legal move.
 * Near the end (few empty squares) it searches deeper.
 */
export function chooseMove(boardIn, color, level = 'normal') {
  const cfg = LEVELS[level] ?? LEVELS.normal;
  const board = boardIn.map((row) => row.slice());
  const list = moves(board, color);
  if (list.length === 0) return null;

  let empties = 0;
  for (const row of board) for (const c of row) if (c === EMPTY) empties++;
  const depth = cfg.depth >= 3 && empties <= 8 ? empties : cfg.depth;

  let best = null;
  let bestScore = -Infinity;
  for (const m of list) {
    apply(board, m, color);
    const v = -negamax(board, opponentOf(color), depth - 1, -Infinity, Infinity, false);
    undo(board, m, color);
    const score = v + Math.random() * cfg.noise; // noise so the AI does not repeat the same game
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return [best.x, best.y];
}
