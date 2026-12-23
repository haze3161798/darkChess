// ============================================================
// sound.js：音效
// 用瀏覽器內建的 Web Audio API 直接合成電子音，不需要任何音檔
// ============================================================

let ctx = null; // 聲音引擎，第一次要發出聲音時才建立（瀏覽器規定要使用者先操作過）
let muted = false;

function ready() {
  if (muted) return false;
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return true;
  } catch {
    return false; // 瀏覽器不支援就安靜地略過，不影響遊戲
  }
}

// 發出一個音：freq 起始音高、to 結束音高、dur 長度（秒）
function tone({ freq, to = freq, dur = 0.12, type = 'square', gain = 0.12, delay = 0 }) {
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const vol = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  osc.frequency.exponentialRampToValueAtTime(Math.max(to, 1), start + dur);
  vol.gain.setValueAtTime(gain, start);
  vol.gain.exponentialRampToValueAtTime(0.001, start + dur);
  osc.connect(vol).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

// 發出一段雜訊（用來做碰撞、爆裂的聲音）
function noise({ dur = 0.3, gain = 0.25, delay = 0, cutoff = 1200 }) {
  const start = ctx.currentTime + delay;
  const length = Math.floor(ctx.sampleRate * dur);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  const vol = ctx.createGain();
  vol.gain.setValueAtTime(gain, start);
  vol.gain.exponentialRampToValueAtTime(0.001, start + dur);
  source.connect(filter).connect(vol).connect(ctx.destination);
  source.start(start);
}

// ---------- 各種音效 ----------
export const sound = {
  select() {
    if (!ready()) return;
    tone({ freq: 880, dur: 0.05, gain: 0.06 });
  },
  flip() {
    if (!ready()) return;
    tone({ freq: 420, to: 1100, dur: 0.16, type: 'triangle', gain: 0.16 });
    tone({ freq: 1400, dur: 0.08, gain: 0.05, delay: 0.16 });
  },
  move() {
    if (!ready()) return;
    tone({ freq: 300, to: 220, dur: 0.09, type: 'triangle', gain: 0.16 });
  },
  capture() {
    if (!ready()) return;
    tone({ freq: 900, to: 120, dur: 0.22, type: 'sawtooth', gain: 0.13 });
    noise({ dur: 0.15, gain: 0.14, cutoff: 2500 });
  },
  undo() {
    if (!ready()) return;
    tone({ freq: 700, to: 350, dur: 0.14, type: 'triangle', gain: 0.12 });
  },
  win() {
    if (!ready()) return;
    [523, 659, 784, 1047].forEach((freq, i) => tone({ freq, dur: 0.18, gain: 0.1, delay: i * 0.12 }));
  },
  lose() {
    if (!ready()) return;
    [392, 330, 262, 196].forEach((freq, i) => tone({ freq, dur: 0.22, type: 'sawtooth', gain: 0.08, delay: i * 0.16 }));
  },
  draw() {
    if (!ready()) return;
    tone({ freq: 440, dur: 0.2, type: 'triangle', gain: 0.12 });
    tone({ freq: 440, dur: 0.3, type: 'triangle', gain: 0.12, delay: 0.25 });
  },
  // 掀桌：一聲巨響，接著一連串棋子落地的喀啦聲
  crash() {
    if (!ready()) return;
    noise({ dur: 0.7, gain: 0.4, cutoff: 700 });
    tone({ freq: 140, to: 35, dur: 0.6, type: 'sawtooth', gain: 0.25 });
    for (let i = 0; i < 16; i++) {
      const delay = 0.5 + Math.random() * 1.6;
      noise({ dur: 0.06, gain: 0.12, delay, cutoff: 3000 + Math.random() * 3000 });
      tone({ freq: 500 + Math.random() * 900, dur: 0.04, type: 'triangle', gain: 0.06, delay });
    }
  },
  setMuted(value) {
    muted = value;
  },
  isMuted() {
    return muted;
  },
};
