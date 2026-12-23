// ============================================================
// rules.js：暗棋規則
// 負責棋盤資料、誰能吃誰、砲怎麼打、勝負判定，不碰任何畫面
// ============================================================

export const ROWS = 4;
export const COLS = 8;

// 棋子大小順序（數字越大越大）
export const RANK = { K: 7, A: 6, E: 5, R: 4, H: 3, C: 2, P: 1 };

// 棋子上顯示的字
export const CHARS = {
  red: { K: '帥', A: '仕', E: '相', R: '俥', H: '傌', C: '炮', P: '兵' },
  black: { K: '將', A: '士', E: '象', R: '車', H: '馬', C: '包', P: '卒' },
};

// 每一方各種棋子的數量
const COUNTS = { K: 1, A: 2, E: 2, R: 2, H: 2, C: 2, P: 5 };

// 上、下、左、右四個方向
const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

// 連續幾步沒有翻棋也沒有吃子就算和局
export const IDLE_LIMIT = 50;

// ---------- 小工具 ----------

// 從某一格往某方向走一步，走出棋盤就回傳 -1
function step(idx, dr, dc) {
  const r = Math.floor(idx / COLS) + dr;
  const c = (idx % COLS) + dc;
  if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return -1;
  return r * COLS + c;
}

export function otherColor(color) {
  return color === 'red' ? 'black' : 'red';
}

// 洗牌
function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// ---------- 建立新棋局 ----------

export function createGame(options) {
  const pieces = [];
  let id = 0;
  for (const color of ['red', 'black']) {
    for (const type of Object.keys(COUNTS)) {
      for (let n = 0; n < COUNTS[type]; n++) {
        pieces.push({ id: id++, color, type, revealed: false });
      }
    }
  }
  return {
    board: shuffle(pieces), // 32 格，每格是棋子或 null
    turn: 0, // 輪到第幾位玩家（0 或 1）
    playerColor: [null, null], // 兩位玩家各是哪一方，第一次翻棋後才決定
    options: { chain: !!options.chain, hitHidden: !!options.hitHidden },
    captured: { red: [], black: [] }, // 被吃掉的棋子
    idleCount: 0, // 連續沒有翻棋、沒有吃子的步數
    chainFrom: null, // 砲連打進行中時，那顆砲所在的格子
    winner: null, // null：進行中；0 或 1：獲勝玩家；'draw'：和局
    reason: null, // 結束原因：wipe、nomove、draw、resign
  };
}

// 複製一份棋局（給電腦推演用，不會動到真正的棋局）
export function cloneGame(state) {
  return {
    ...state,
    board: state.board.map((p) => (p ? { ...p } : null)),
    playerColor: [...state.playerColor],
    captured: { red: [...state.captured.red], black: [...state.captured.black] },
  };
}

// ---------- 吃子規則 ----------

// 一般棋子（砲以外）a 能不能吃 b
export function canCapture(a, b) {
  if (a.type === 'K' && b.type === 'P') return false; // 將不能吃兵
  if (a.type === 'P' && b.type === 'K') return true; // 兵可以吃將
  return RANK[a.type] >= RANK[b.type];
}

// 砲的吃法：往四個方向看，中間剛好隔一顆棋，就能打到後面那顆
export function cannonCaptures(state, from, color) {
  const result = [];
  for (const [dr, dc] of DIRS) {
    let idx = step(from, dr, dc);
    let screens = 0;
    while (idx >= 0) {
      const target = state.board[idx];
      if (target) {
        if (screens === 1) {
          if (target.revealed) {
            if (target.color !== color) result.push({ type: 'capture', from, to: idx, hidden: false });
          } else if (state.options.hitHidden) {
            result.push({ type: 'capture', from, to: idx, hidden: true });
          }
          break;
        }
        screens++;
      }
      idx = step(idx, dr, dc);
    }
  }
  return result;
}

// ---------- 列出目前所有合法的走法 ----------

export function generateMoves(state) {
  if (state.winner !== null) return [];
  const color = state.playerColor[state.turn];

  // 砲連打進行中：只能繼續用那顆砲吃，或選擇停手
  if (state.chainFrom !== null) {
    return [...cannonCaptures(state, state.chainFrom, color), { type: 'endChain' }];
  }

  const moves = [];
  for (let i = 0; i < state.board.length; i++) {
    const piece = state.board[i];
    if (!piece) continue;
    if (!piece.revealed) {
      moves.push({ type: 'flip', at: i });
      continue;
    }
    if (piece.color !== color) continue;
    for (const [dr, dc] of DIRS) {
      const j = step(i, dr, dc);
      if (j < 0) continue;
      const target = state.board[j];
      if (!target) {
        moves.push({ type: 'move', from: i, to: j });
      } else if (piece.type === 'C') {
        // 砲不能吃隔壁的棋，只能隔一顆打（在下面另外處理）
      } else if (target.revealed) {
        if (target.color !== color && canCapture(piece, target)) {
          moves.push({ type: 'capture', from: i, to: j, hidden: false });
        }
      } else if (state.options.hitHidden) {
        // 暗吃：去吃隔壁還沒翻開的棋，吃不吃得掉要翻開才知道
        moves.push({ type: 'capture', from: i, to: j, hidden: true });
      }
    }
    if (piece.type === 'C') moves.push(...cannonCaptures(state, i, color));
  }
  return moves;
}

// ---------- 勝負判定 ----------

function countPieces(state) {
  const count = { red: 0, black: 0 };
  for (const piece of state.board) if (piece) count[piece.color]++;
  return count;
}

// 某一方的棋子被吃光了嗎
function checkWipe(state) {
  if (state.playerColor[0] === null) return false;
  const count = countPieces(state);
  for (const player of [0, 1]) {
    if (count[state.playerColor[player]] === 0) {
      state.winner = 1 - player;
      state.reason = 'wipe';
      return true;
    }
  }
  return false;
}

// 換下一位玩家，並檢查棋局是否結束
function endTurn(state) {
  state.chainFrom = null;
  state.turn = 1 - state.turn;
  if (checkWipe(state)) return;
  if (generateMoves(state).length === 0) {
    state.winner = 1 - state.turn;
    state.reason = 'nomove';
    return;
  }
  if (state.idleCount >= IDLE_LIMIT) {
    state.winner = 'draw';
    state.reason = 'draw';
  }
}

// ---------- 執行一步棋 ----------
// 會直接修改棋局，並回傳「發生了什麼事」讓畫面播放動畫

export function applyMove(state, move) {
  const me = state.turn;

  if (move.type === 'flip') {
    const piece = state.board[move.at];
    piece.revealed = true;
    if (state.playerColor[me] === null) {
      state.playerColor[me] = piece.color;
      state.playerColor[1 - me] = otherColor(piece.color);
    }
    state.idleCount = 0;
    endTurn(state);
    return { type: 'flip', at: move.at, piece };
  }

  if (move.type === 'move') {
    const piece = state.board[move.from];
    state.board[move.to] = piece;
    state.board[move.from] = null;
    state.idleCount++;
    endTurn(state);
    return { type: 'move', from: move.from, to: move.to, piece };
  }

  if (move.type === 'capture') {
    const piece = state.board[move.from];
    const target = state.board[move.to];
    const wasHidden = !target.revealed;

    // 暗吃失敗（翻開是自己人，或是比自己大而吃不掉）：
    // 只把那顆棋翻開，出手的棋留在原地，直接換對方
    const edible = target.color !== piece.color && (piece.type === 'C' || canCapture(piece, target));
    if (wasHidden && !edible) {
      target.revealed = true;
      state.idleCount = 0;
      endTurn(state);
      return { type: 'reveal', from: move.from, at: move.to, piece: target };
    }

    target.revealed = true;
    state.captured[target.color].push(target);
    const slot = state.captured[target.color].length - 1;
    state.board[move.to] = piece;
    state.board[move.from] = null;
    state.idleCount = 0;

    // 砲連打：吃完還能再吃，就留在同一位玩家手上
    const canChain =
      piece.type === 'C' &&
      state.options.chain &&
      cannonCaptures(state, move.to, piece.color).length > 0;
    if (canChain) {
      state.chainFrom = move.to;
      checkWipe(state);
    } else {
      endTurn(state);
    }
    return { type: 'capture', from: move.from, to: move.to, piece, captured: target, slot, wasHidden };
  }

  // 砲停手
  endTurn(state);
  return { type: 'endChain' };
}

// 認輸
export function resign(state, player) {
  state.winner = 1 - player;
  state.reason = 'resign';
}
