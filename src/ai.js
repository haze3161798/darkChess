// ============================================================
// ai.js：電腦對手
// 入門：看眼前這一步（能吃就吃、會被吃就逃、沒事就翻棋）
// 進階：往後推算幾步，翻棋時用「可能翻到什麼」的機率來評估
// 兩種難度都不會偷看還沒翻開的棋子
// ============================================================

import { generateMoves, applyMove, cloneGame, canCapture } from './rules.js';

// 每種棋子的價值（砲和兵的實際威力比大小順序高，所以另外給分）
const VALUE = { K: 100, A: 55, E: 30, R: 18, H: 10, C: 32, P: 8 };

function randomPick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

// 某一格的棋子，下一步會不會被對方吃掉
function isAttacked(state, idx) {
  const piece = state.board[idx];
  if (!piece) return false;
  const probe = cloneGame(state);
  probe.chainFrom = null;
  probe.winner = null;
  // 假裝輪到對方，看對方有沒有能吃到這一格的走法
  probe.turn = probe.playerColor[0] === piece.color ? 1 : 0;
  return generateMoves(probe).some((m) => m.type === 'capture' && !m.hidden && m.to === idx);
}

// ---------- 入門難度 ----------

function chooseBeginner(state) {
  const moves = generateMoves(state);
  let best = null;
  let bestScore = -Infinity;

  for (const move of moves) {
    let score = Math.random() * 4; // 加一點隨機，讓電腦不會每次都下一樣
    if (move.type === 'flip') {
      score += 3;
    } else if (move.type === 'endChain') {
      score += 0;
    } else if (move.hidden) {
      score += 4; // 暗吃：不知道會翻到什麼，當成小賭一把
    } else {
      const piece = state.board[move.from];
      const next = cloneGame(state);
      applyMove(next, move);
      const dangerAfter = isAttacked(next, move.to);
      if (move.type === 'capture') {
        const target = state.board[move.to];
        score += 10 + VALUE[target.type];
        if (dangerAfter) score -= VALUE[piece.type] * 0.5;
      } else {
        if (isAttacked(state, move.from)) score += VALUE[piece.type] * 0.8;
        if (dangerAfter) score -= VALUE[piece.type];
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = move;
    }
  }
  return best;
}

// ---------- 進階難度 ----------

// 局面評分：自己的棋子總價值減掉對方的
// 沒翻開的棋子也算進去，因為「還剩哪些棋沒出現」是數得出來的公開資訊
function evaluate(state, color) {
  let score = 0;
  for (const piece of state.board) {
    if (!piece) continue;
    score += piece.color === color ? VALUE[piece.type] : -VALUE[piece.type];
  }
  return score;
}

// 需要靠運氣的走法（翻棋、暗吃）
function isChance(move) {
  return move.type === 'flip' || (move.type === 'capture' && move.hidden);
}

// 往後推算：me 是電腦自己，回傳對電腦來說這個局面有多好
function search(state, depth, alpha, beta, me) {
  if (state.winner !== null) {
    if (state.winner === 'draw') return 0;
    return state.winner === me ? 9000 + depth : -9000 - depth;
  }
  const myColor = state.playerColor[me];
  if (depth <= 0) return evaluate(state, myColor);

  const maximizing = state.turn === me;
  const all = generateMoves(state);
  const moves = all.filter((m) => !isChance(m));
  // 吃子的走法先算，可以更快排除不好的選擇
  moves.sort((a, b) => captureValue(state, b) - captureValue(state, a));

  let best = maximizing ? -Infinity : Infinity;
  // 還能翻棋或打暗子時，把「維持現狀」當成一個選項（結果不可預測，不往下推）
  if (all.length > moves.length) {
    best = evaluate(state, myColor);
    if (maximizing) alpha = Math.max(alpha, best);
    else beta = Math.min(beta, best);
  }

  for (const move of moves) {
    if (alpha >= beta) break;
    const next = cloneGame(state);
    applyMove(next, move);
    const value = search(next, depth - 1, alpha, beta, me);
    if (maximizing) {
      if (value > best) best = value;
      alpha = Math.max(alpha, best);
    } else {
      if (value < best) best = value;
      beta = Math.min(beta, best);
    }
  }
  return Number.isFinite(best) ? best : evaluate(state, myColor);
}

function captureValue(state, move) {
  if (move.type !== 'capture') return 0;
  return VALUE[state.board[move.to].type];
}

// 靠運氣的走法：把「那一格可能是什麼棋」的每種情況都算一次，依機率加權平均
function expectedValue(state, move, me) {
  const pos = move.type === 'flip' ? move.at : move.to;

  // 統計還沒翻開的棋子有哪些種類、各幾顆
  const pool = new Map();
  state.board.forEach((piece, idx) => {
    if (!piece || piece.revealed) return;
    const key = piece.color + piece.type;
    if (!pool.has(key)) pool.set(key, { count: 0, sample: idx });
    pool.get(key).count++;
  });

  let total = 0;
  let sum = 0;
  for (const { count, sample } of pool.values()) {
    // 假設那一格是這種棋：把兩顆暗子的位置對調後再推演
    const next = cloneGame(state);
    [next.board[pos], next.board[sample]] = [next.board[sample], next.board[pos]];
    applyMove(next, move);
    sum += count * search(next, 3, -Infinity, Infinity, me);
    total += count;
  }
  return sum / total;
}

function chooseAdvanced(state) {
  const me = state.turn;
  const moves = generateMoves(state);
  let best = null;
  let bestScore = -Infinity;

  for (const move of moves) {
    let score;
    if (isChance(move)) {
      score = expectedValue(state, move, me);
    } else {
      const next = cloneGame(state);
      applyMove(next, move);
      score = search(next, 5, -Infinity, Infinity, me);
    }
    score += Math.random() * 0.5;
    if (score > bestScore) {
      bestScore = score;
      best = move;
    }
  }
  return best;
}

// ---------- 判斷是不是已經沒救了（沒救就掀桌認輸） ----------

// attacker 這顆棋有沒有可能吃掉 target（砲只要場上還有第三顆棋可以當砲架就算可以）
function couldEverCapture(attacker, target, totalPieces) {
  if (attacker.type === 'C') return totalPieces >= 3;
  return canCapture(attacker, target);
}

// 只在「所有棋子都翻開」之後才判斷，因為還有暗子就還有翻盤的運氣
// 符合下面任一種就算沒救：
// 1. 往後推算，不管怎麼走都會在幾步內輸掉
// 2. 自己剩下的棋子永遠吃不到對方任何一顆，而對方吃得到自己
export function shouldResign(state) {
  if (state.winner !== null || state.chainFrom !== null) return false;
  const me = state.turn;
  const myColor = state.playerColor[me];
  if (myColor === null) return false;
  const pieces = state.board.filter(Boolean);
  if (pieces.some((p) => !p.revealed)) return false;

  const mine = pieces.filter((p) => p.color === myColor);
  const theirs = pieces.filter((p) => p.color !== myColor);
  const iCanBite = mine.some((a) => theirs.some((t) => couldEverCapture(a, t, pieces.length)));
  const theyCanBite = theirs.some((a) => mine.some((t) => couldEverCapture(a, t, pieces.length)));
  if (!iCanBite && theyCanBite) return true;

  const moves = generateMoves(state);
  return moves.every((move) => {
    const next = cloneGame(state);
    applyMove(next, move);
    return search(next, 5, -Infinity, Infinity, me) <= -9000;
  });
}

// ---------- 對外的入口 ----------

export function chooseMove(state, level) {
  const moves = generateMoves(state);
  if (moves.length === 0) return null;
  // 還沒決定陣營時（開局第一手），隨便翻一顆
  if (state.playerColor[state.turn] === null) return randomPick(moves);
  return level === 'advanced' ? chooseAdvanced(state) : chooseBeginner(state);
}
