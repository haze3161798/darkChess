// ============================================================
// main.js：啟動整個遊戲
// 把規則、3D 畫面、電腦對手和介面按鈕串在一起
// ============================================================

import './style.css';
import { createGame, cloneGame, generateMoves, applyMove, resign } from './rules.js';
import { createScene } from './scene.js';
import { chooseMove, shouldResign } from './ai.js';
import { sound } from './sound.js';

// ---------- 取得畫面上的元件 ----------
const $ = (id) => document.getElementById(id);
const statusEl = $('status');
const endChainBtn = $('endChainBtn');
const resignBtn = $('resignBtn');
const undoBtn = $('undoBtn');
const muteBtn = $('muteBtn');
const setupModal = $('setupModal');
const rulesModal = $('rulesModal');
const resignModal = $('resignModal');
const resultModal = $('resultModal');

const SIDE_NAME = { red: '紅方', black: '黑方' };

// ---------- 遊戲狀態 ----------
let game = null; // 目前的棋局
let config = { mode: 'pvp', level: 'beginner', chain: false, hitHidden: false };
let selected = null; // 目前選取的格子
let locked = true; // 動畫播放或電腦思考時鎖住點擊，避免狀態錯亂
let history = []; // 每一步之前的棋局備份，悔棋時用
let lastMove = null; // 上一步走了哪裡（給畫面標示用）
let session = 0; // 每開一局加一，用來作廢上一局還沒跑完的動畫和計時

const scene = createScene($('stage'), { onCellClick });

// ---------- 小工具 ----------
function playerName(player) {
  if (config.mode === 'ai') return player === 0 ? '你' : '電腦';
  return player === 0 ? '玩家一' : '玩家二';
}

function isAiTurn() {
  return config.mode === 'ai' && game.turn === 1;
}

function nameWithSide(player) {
  const color = game.playerColor[player];
  return color ? `${playerName(player)}（${SIDE_NAME[color]}）` : playerName(player);
}

// ---------- 更新頂部資訊列與按鈕 ----------
function refreshUI() {
  for (const player of [0, 1]) {
    const color = game.playerColor[player];
    $(`player${player}Name`).textContent = playerName(player);
    const sideEl = $(`player${player}Side`);
    sideEl.textContent = color ? SIDE_NAME[color] : '未定';
    sideEl.className = 'player-side' + (color ? ` ${color}` : '');
    const left = color ? game.board.filter((p) => p && p.color === color).length : 16;
    $(`player${player}Left`).textContent = `剩 ${left} 子`;
    $(`player${player}`).classList.toggle('active', game.winner === null && game.turn === player);
  }

  const chaining = game.winner === null && game.chainFrom !== null && !isAiTurn();
  endChainBtn.hidden = !chaining;
  resignBtn.disabled = game.winner !== null;
  undoBtn.disabled = history.length === 0 || game.winner !== null || isAiTurn();

  if (game.winner !== null) {
    statusEl.textContent = '遊戲結束';
  } else if (isAiTurn()) {
    statusEl.textContent = '電腦思考中…';
  } else if (chaining) {
    statusEl.textContent = '砲可以繼續打，或按「砲停手」結束這一手';
  } else if (game.playerColor[0] === null) {
    statusEl.textContent = `${playerName(game.turn)}先手，請點一顆棋子翻開`;
  } else {
    statusEl.textContent = `輪到 ${nameWithSide(game.turn)}`;
  }
}

// ---------- 顯示選取的棋子能走到哪裡 ----------
function highlight() {
  if (selected === null) {
    scene.setHighlights(null, []);
    return;
  }
  const targets = generateMoves(game)
    .filter((m) => m.from === selected)
    .map((m) => ({ idx: m.to, kind: m.type }));
  scene.setHighlights(selected, targets);
}

// ---------- 執行一步棋並播放動畫 ----------
// byHuman：這一步是不是玩家自己下的（是的話先備份，之後才能悔棋）
async function perform(move, byHuman) {
  const mySession = session;
  locked = true;
  selected = null;
  scene.setHighlights(null, []);
  if (byHuman) history.push({ game: cloneGame(game), lastMove });

  const event = applyMove(game, move);
  if (event.type === 'flip' || event.type === 'reveal') lastMove = { to: event.at };
  else if (event.type !== 'endChain') lastMove = { from: event.from, to: event.to };
  scene.setLastMove(lastMove);
  refreshUI();
  if (event.type === 'flip' || event.type === 'reveal') {
    sound.flip();
    await scene.animateFlip(event.piece.id);
  } else if (event.type === 'move') {
    sound.move();
    await scene.animateMove(event.piece.id, event.to);
  } else if (event.type === 'capture') {
    sound.capture();
    await scene.animateCapture(event.piece.id, event.to, event.captured.id, event.captured.color, event.slot);
  }
  if (mySession !== session) return; // 這一局已經被重新開始或掀桌了

  if (game.winner !== null) {
    showResult(700);
    return;
  }
  if (isAiTurn()) {
    aiTurn();
    return;
  }
  // 砲連打：自動選取那顆砲，讓玩家直接點下一個目標
  if (game.chainFrom !== null) {
    selected = game.chainFrom;
    highlight();
  }
  locked = false;
  refreshUI();
}

// ---------- 悔棋：退回玩家自己的上一步 ----------
function undo() {
  if (!game || locked || game.winner !== null || history.length === 0) return;
  session++;
  const backup = history.pop();
  game = backup.game;
  lastMove = backup.lastMove;
  selected = null;
  scene.reset(game.board, game.captured);
  scene.setLastMove(lastMove);
  sound.undo();
  // 如果退回到砲連打的途中，繼續選取那顆砲
  if (game.chainFrom !== null) {
    selected = game.chainFrom;
    highlight();
  }
  refreshUI();
}

// ---------- 電腦下棋 ----------
function aiTurn() {
  const mySession = session;
  locked = true;
  // 稍等一下再下，讓玩家看得清楚電腦走了哪一步
  setTimeout(() => {
    if (mySession !== session || game.winner !== null) return;
    // 電腦發現再玩下去也沒救了，就自己掀桌
    if (shouldResign(game)) {
      statusEl.textContent = '電腦發現大勢已去…';
      setTimeout(() => {
        if (mySession === session && game.winner === null) doResign(1);
      }, 900);
      return;
    }
    const move = chooseMove(game, config.level);
    if (move) perform(move, false);
  }, 500);
}

// ---------- 玩家點了棋盤上的某一格 ----------
function onCellClick(idx) {
  if (!game || locked || game.winner !== null || isAiTurn()) return;
  const moves = generateMoves(game);

  // 已經選了棋子：點到可以走或可以吃的格子就執行
  if (selected !== null) {
    const move = moves.find((m) => m.from === selected && m.to === idx);
    if (move) {
      perform(move, true);
      return;
    }
    if (game.chainFrom !== null) return; // 砲連打時不能換棋子
    // 點到自己另一顆可以動的棋子就改選它，否則取消選取
    selected = moves.some((m) => m.from === idx) && idx !== selected ? idx : null;
    if (selected !== null) sound.select();
    highlight();
    return;
  }

  const piece = game.board[idx];
  if (!piece) return;
  if (!piece.revealed) {
    const flip = moves.find((m) => m.type === 'flip' && m.at === idx);
    if (flip) perform(flip, true);
    return;
  }
  if (moves.some((m) => m.from === idx)) {
    selected = idx;
    sound.select();
    highlight();
  }
}

// ---------- 結算 ----------
function showResult(delay) {
  const mySession = session;
  locked = true;
  refreshUI();
  let title = '遊戲結束';
  let text = '';
  let jingle = 'win';
  if (game.winner === 'draw') {
    jingle = 'draw';
    title = '和局';
    text = '連續 50 步沒有翻棋也沒有吃子，這一局平手。';
  } else {
    const winner = game.winner;
    const loser = 1 - winner;
    if (config.mode === 'ai') title = winner === 0 ? '你贏了！' : '電腦獲勝';
    if (config.mode === 'ai' && winner === 1) jingle = 'lose';
    else title = `${playerName(winner)}獲勝！`;
    if (game.reason === 'resign') text = `${nameWithSide(loser)}掀桌認輸了。`;
    else if (game.reason === 'nomove') text = `${nameWithSide(loser)}已經無棋可走。`;
    else text = `${nameWithSide(loser)}的棋子被吃光了。`;
  }
  setTimeout(() => {
    if (mySession !== session) return;
    $('resultTitle').textContent = title;
    $('resultText').textContent = text;
    resultModal.hidden = false;
    sound[jingle]();
  }, delay);
}

// ---------- 開始新的一局 ----------
function startGame() {
  config = {
    mode: document.querySelector('input[name="mode"]:checked').value,
    level: document.querySelector('input[name="level"]:checked').value,
    chain: $('optChain').checked,
    hitHidden: $('optHidden').checked,
  };
  session++;
  game = createGame({ chain: config.chain, hitHidden: config.hitHidden });
  selected = null;
  locked = false;
  history = [];
  lastMove = null;
  scene.reset(game.board);
  setupModal.hidden = true;
  resultModal.hidden = true;
  refreshUI();
}

function openSetup() {
  $('setupCancelBtn').hidden = !game;
  resultModal.hidden = true;
  setupModal.hidden = false;
}

// ---------- 按鈕事件 ----------

// 選「對電腦」時才顯示難度選項
document.querySelectorAll('input[name="mode"]').forEach((input) => {
  input.addEventListener('change', () => {
    $('levelField').hidden = document.querySelector('input[name="mode"]:checked').value !== 'ai';
  });
});

$('startBtn').addEventListener('click', startGame);
$('setupCancelBtn').addEventListener('click', () => (setupModal.hidden = true));
$('restartBtn').addEventListener('click', openSetup);
$('againBtn').addEventListener('click', openSetup);

$('rulesBtn').addEventListener('click', () => (rulesModal.hidden = false));
$('rulesCloseBtn').addEventListener('click', () => (rulesModal.hidden = true));

endChainBtn.addEventListener('click', () => {
  if (!game || locked || game.chainFrom === null || isAiTurn()) return;
  perform({ type: 'endChain' }, true);
});

// 認輸：先確認，確定後掀桌
resignBtn.addEventListener('click', () => {
  if (!game || game.winner !== null) return;
  const who = config.mode === 'ai' ? 0 : game.turn;
  $('resignText').textContent =
    config.mode === 'ai'
      ? '按下確定後就會掀桌，這一局算電腦贏。'
      : `目前輪到${nameWithSide(who)}。按下確定後就會掀桌，這一局算對方贏。`;
  resignModal.hidden = false;
});
$('resignCancelBtn').addEventListener('click', () => (resignModal.hidden = true));
$('resignOkBtn').addEventListener('click', () => {
  resignModal.hidden = true;
  if (!game || game.winner !== null) return;
  doResign(config.mode === 'ai' ? 0 : game.turn);
});

// 認輸並掀桌（who：認輸的是第幾位玩家，電腦認輸時也走這裡）
function doResign(who) {
  resignModal.hidden = true;
  session++; // 作廢還在進行的動畫和電腦思考
  resign(game, who);
  selected = null;
  sound.crash();
  scene.flipTable();
  showResult(4600);
}

// 悔棋
undoBtn.addEventListener('click', undo);

// 音效開關
muteBtn.addEventListener('click', () => {
  const muted = !sound.isMuted();
  sound.setMuted(muted);
  muteBtn.textContent = muted ? '音效：關' : '音效：開';
  muteBtn.setAttribute('aria-pressed', String(muted));
});
