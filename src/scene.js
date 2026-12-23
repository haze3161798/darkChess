// ============================================================
// scene.js：3D 畫面
// 負責棋桌、棋子、燈光、霓虹泛光、動畫，以及「點到哪一格」的判斷
// ============================================================

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ROWS, COLS, CHARS } from './rules.js';
import { createFlip } from './flipTable.js';

// ---------- 尺寸設定 ----------
const CELL = 1.2; // 每一格的寬度
const PIECE_R = 0.48; // 棋子半徑
const PIECE_H = 0.22; // 棋子厚度
const TABLE_W = 11.6;
const TABLE_T = 0.3;
const TABLE_D = 8.6;
const FLOOR_Y = -4.5;
const TRAY_Z = 3.7; // 被吃掉的棋子擺放的位置（桌子前後兩側）
const TRAY_SCALE = 0.6;

// ---------- 配色 ----------
const NEON = { red: '#ff2a6d', black: '#05d9e8' };
const COLOR_BG = 0x05010f;

// 棋盤格子編號 → 3D 座標
function cellPos(idx) {
  const r = Math.floor(idx / COLS);
  const c = idx % COLS;
  return new THREE.Vector3((c - (COLS - 1) / 2) * CELL, PIECE_H / 2, (r - (ROWS - 1) / 2) * CELL);
}

// 被吃掉的棋子擺在桌邊的第幾個位置
function trayPos(color, slot) {
  const z = color === 'red' ? TRAY_Z : -TRAY_Z;
  return new THREE.Vector3((slot - 7.5) * 0.7, (PIECE_H * TRAY_SCALE) / 2, z);
}

// ---------- 用 Canvas 畫出棋子的字和背面花紋 ----------

function makeLabelTexture(char, color) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0b0b1a';
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 14, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 30, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = 'bold 136px "Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(char, size / 2, size / 2 + 6);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeBackTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0b0b1a';
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#7b2cff';
  ctx.shadowColor = '#7b2cff';
  ctx.shadowBlur = 10;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 16, 0, Math.PI * 2);
  ctx.stroke();
  // 中央的六角形電路花紋
  ctx.lineWidth = 4;
  for (const radius of [70, 40]) {
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = (Math.PI / 3) * i + Math.PI / 6;
      const x = size / 2 + Math.cos(a) * radius;
      const y = size / 2 + Math.sin(a) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.fillStyle = '#7b2cff';
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 12, 0, Math.PI * 2);
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// 動畫的緩動曲線（先快後慢再停）
function ease(k) {
  return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
}

// ============================================================
// 建立整個 3D 場景
// ============================================================
export function createScene(container, { onCellClick }) {
  // ---------- 基本設定：畫布、場景、攝影機 ----------
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLOR_BG);
  scene.fog = new THREE.Fog(COLOR_BG, 25, 80);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
  const CAMERA_DIR = new THREE.Vector3(0, 0.84, 0.54).normalize();

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.minDistance = 8;
  controls.maxDistance = 60;
  controls.maxPolarAngle = 1.3; // 不讓視角繞到桌子下面偷看暗子
  controls.target.set(0, 0, 0);

  // ---------- 燈光 ----------
  scene.add(new THREE.AmbientLight(0x8888ff, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(3, 10, 6);
  scene.add(sun);
  const pink = new THREE.PointLight(0xff2a6d, 60, 30);
  pink.position.set(-7, 4, 5);
  scene.add(pink);
  const cyan = new THREE.PointLight(0x05d9e8, 60, 30);
  cyan.position.set(7, 4, -5);
  scene.add(cyan);

  // ---------- 霓虹泛光後製 ----------
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.5, 0.2);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // ---------- 地板 ----------
  const grid = new THREE.GridHelper(160, 80, 0xff2a6d, 0x3a1a7a);
  grid.position.y = FLOOR_Y;
  scene.add(grid);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(160, 160),
    new THREE.MeshBasicMaterial({ color: 0x030008 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR_Y - 0.02;
  scene.add(floor);

  // ---------- 棋桌（桌面、桌腳、棋盤格線都放在同一組，掀桌時一起動） ----------
  const tableGroup = new THREE.Group();
  scene.add(tableGroup);
  const tableMat = new THREE.MeshStandardMaterial({ color: 0x12122a, metalness: 0.5, roughness: 0.45 });
  tableGroup.add(new THREE.Mesh(new THREE.BoxGeometry(TABLE_W, TABLE_T, TABLE_D), tableMat));

  // 桌面邊緣的霓虹線
  const edge = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(TABLE_W, TABLE_T, TABLE_D)),
    new THREE.LineBasicMaterial({ color: 0x7b2cff })
  );
  tableGroup.add(edge);

  // 四支桌腳
  const legHeight = -FLOOR_Y - TABLE_T;
  const legs = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = {
        x: sx * (TABLE_W / 2 - 0.5),
        y: -TABLE_T / 2 - legHeight / 2,
        z: sz * (TABLE_D / 2 - 0.5),
        hw: 0.2,
        hh: legHeight / 2,
        hd: 0.2,
      };
      legs.push(leg);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.4, legHeight, 0.4), tableMat);
      mesh.position.set(leg.x, leg.y, leg.z);
      tableGroup.add(mesh);
    }
  }

  // 棋盤格線
  const linePoints = [];
  const halfW = (COLS * CELL) / 2;
  const halfD = (ROWS * CELL) / 2;
  const lineY = TABLE_T / 2 + 0.005;
  for (let c = 0; c <= COLS; c++) {
    const x = -halfW + c * CELL;
    linePoints.push(x, lineY, -halfD, x, lineY, halfD);
  }
  for (let r = 0; r <= ROWS; r++) {
    const z = -halfD + r * CELL;
    linePoints.push(-halfW, lineY, z, halfW, lineY, z);
  }
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePoints, 3));
  tableGroup.add(new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x05d9e8 })));

  // ---------- 提示標記：選取中的棋子、可以走的格子、可以吃的棋子 ----------
  const markY = TABLE_T / 2 + 0.012;
  function makeMark(inner, outer, color) {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(inner, outer, 40),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.95 })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.visible = false;
    tableGroup.add(mesh);
    return mesh;
  }
  const selectMark = makeMark(PIECE_R + 0.03, PIECE_R + 0.11, 0xfff01f);
  const moveMarks = [];
  const captureMarks = [];
  for (let i = 0; i < 8; i++) {
    moveMarks.push(makeMark(0.1, 0.2, 0x39ff14));
    captureMarks.push(makeMark(PIECE_R + 0.03, PIECE_R + 0.11, 0xff3b3b));
  }

  // 上一步的標記：橘色大圈是棋子走到的位置，橘色小圈是它原本的位置
  const lastToMark = makeMark(PIECE_R + 0.14, PIECE_R + 0.19, 0xff9f1c);
  const lastFromMark = makeMark(0.26, 0.31, 0xff9f1c);

  function setLastMove(last) {
    lastToMark.visible = false;
    lastFromMark.visible = false;
    if (!last) return;
    if (last.to !== undefined && last.to !== null) placeMark(lastToMark, last.to);
    if (last.from !== undefined && last.from !== null) placeMark(lastFromMark, last.from);
  }

  function placeMark(mesh, idx) {
    const p = cellPos(idx);
    mesh.position.set(p.x, markY, p.z);
    mesh.visible = true;
  }

  function setHighlights(selected, targets) {
    selectMark.visible = false;
    moveMarks.forEach((m) => (m.visible = false));
    captureMarks.forEach((m) => (m.visible = false));
    if (selected === null || selected === undefined) return;
    placeMark(selectMark, selected);
    let mi = 0;
    let ci = 0;
    for (const target of targets) {
      if (target.kind === 'capture' && ci < captureMarks.length) placeMark(captureMarks[ci++], target.idx);
      else if (target.kind === 'move' && mi < moveMarks.length) placeMark(moveMarks[mi++], target.idx);
    }
  }

  // ---------- 棋子 ----------
  const bodyGeo = new THREE.CylinderGeometry(PIECE_R, PIECE_R, PIECE_H, 40);
  const faceGeo = new THREE.CircleGeometry(PIECE_R * 0.95, 40);
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1c1c38, metalness: 0.6, roughness: 0.35 });
  const backMat = new THREE.MeshBasicMaterial({ map: makeBackTexture() });
  const labelMats = {};
  function labelMat(piece) {
    const key = piece.color + piece.type;
    if (!labelMats[key]) {
      labelMats[key] = new THREE.MeshBasicMaterial({
        map: makeLabelTexture(CHARS[piece.color][piece.type], NEON[piece.color]),
      });
    }
    return labelMats[key];
  }

  const pieceGroups = new Map(); // 棋子編號 → 3D 物件

  function makePiece(piece, position, scale = 1) {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(bodyGeo, bodyMat));
    // 正面（有字的那一面）
    const top = new THREE.Mesh(faceGeo, labelMat(piece));
    top.rotation.x = -Math.PI / 2;
    top.position.y = PIECE_H / 2 + 0.003;
    group.add(top);
    // 背面（花紋）
    const bottom = new THREE.Mesh(faceGeo, backMat);
    bottom.rotation.x = Math.PI / 2;
    bottom.position.y = -PIECE_H / 2 - 0.003;
    group.add(bottom);
    group.position.copy(position);
    group.scale.setScalar(scale);
    // 還沒翻開的棋子整顆倒扣
    group.rotation.x = piece.revealed ? 0 : Math.PI;
    scene.add(group);
    pieceGroups.set(piece.id, group);
  }

  // ---------- 動畫管理 ----------
  let tweens = [];
  function tween(duration, update) {
    return new Promise((resolve) => {
      tweens.push({ t: 0, duration, update, resolve });
    });
  }

  function animateFlip(id) {
    const group = pieceGroups.get(id);
    const baseY = group.position.y;
    return tween(0.45, (k) => {
      group.rotation.x = Math.PI * (1 - k);
      group.position.y = baseY + Math.sin(k * Math.PI) * 0.9;
    });
  }

  function animateMove(id, toIdx, hop = 0.25, duration = 0.25) {
    const group = pieceGroups.get(id);
    const from = group.position.clone();
    const to = cellPos(toIdx);
    return tween(duration, (k) => {
      group.position.lerpVectors(from, to, k);
      group.position.y = to.y + Math.sin(k * Math.PI) * hop;
    });
  }

  // 吃子：被吃的棋子飛到桌邊，吃的那顆跳過去
  function animateCapture(id, toIdx, capturedId, capturedColor, slot) {
    const victim = pieceGroups.get(capturedId);
    const from = victim.position.clone();
    const to = trayPos(capturedColor, slot);
    const startRot = victim.rotation.x;
    const fly = tween(0.5, (k) => {
      victim.position.lerpVectors(from, to, k);
      victim.position.y = from.y + (to.y - from.y) * k + Math.sin(k * Math.PI) * 1.6;
      victim.rotation.x = startRot * (1 - k);
      victim.scale.setScalar(1 + (TRAY_SCALE - 1) * k);
    });
    const dist = pieceGroups.get(id).position.distanceTo(cellPos(toIdx));
    const jump = animateMove(id, toIdx, dist > CELL * 1.5 ? 1.1 : 0.4, 0.35);
    return Promise.all([fly, jump]);
  }

  // ---------- 掀桌 ----------
  let flip = null;
  let flipTime = 0; // 掀桌後經過的時間（秒）
  const shake = new THREE.Vector3(); // 鏡頭震動的偏移量
  const BLOOM_NORMAL = 0.55;
  function flipTable() {
    if (flip) return;
    flipTime = 0;
    tweens = [];
    setHighlights(null, []);
    setLastMove(null);
    const pieces = [];
    for (const group of pieceGroups.values()) {
      pieces.push({ group, radius: PIECE_R * group.scale.x, height: PIECE_H * group.scale.x });
    }
    flip = createFlip({
      table: { group: tableGroup, width: TABLE_W, thickness: TABLE_T, depth: TABLE_D, legs },
      pieces,
      floorY: FLOOR_Y,
    });
    // 鏡頭往後拉遠，才看得到整個掀桌的場面
    const from = camera.position.clone();
    const to = from.clone().multiplyScalar(1.9);
    const targetFrom = controls.target.clone();
    const targetTo = new THREE.Vector3(0, 1, 0);
    tween(1.1, (k) => {
      camera.position.lerpVectors(from, to, k);
      controls.target.lerpVectors(targetFrom, targetTo, k);
    });
  }

  // ---------- 重新擺好一盤棋 ----------
  // board：棋盤上的棋子；captured：已經被吃掉、要擺在桌邊的棋子
  function reset(board, captured = { red: [], black: [] }) {
    flip = null;
    tweens = [];
    camera.position.sub(shake);
    shake.set(0, 0, 0);
    bloom.strength = BLOOM_NORMAL;
    for (const group of pieceGroups.values()) scene.remove(group);
    pieceGroups.clear();
    tableGroup.position.set(0, -TABLE_T / 2, 0);
    tableGroup.quaternion.identity();
    controls.target.set(0, 0, 0);
    resize(); // 把鏡頭擺回原本的位置
    setHighlights(null, []);
    setLastMove(null);
    board.forEach((piece, idx) => {
      if (piece) makePiece(piece, cellPos(idx));
    });
    for (const color of ['red', 'black']) {
      captured[color].forEach((piece, slot) => makePiece(piece, trayPos(color, slot), TRAY_SCALE));
    }
  }
  tableGroup.position.set(0, -TABLE_T / 2, 0);

  // ---------- 點擊判斷：把滑鼠／手指位置換算成棋盤格子 ----------
  const raycaster = new THREE.Raycaster();
  const pickPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -PIECE_H / 2);
  const hit = new THREE.Vector3();
  let downAt = null;

  renderer.domElement.addEventListener('pointerdown', (e) => {
    downAt = { x: e.clientX, y: e.clientY };
  });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!downAt) return;
    const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
    downAt = null;
    if (moved > 6 || flip) return; // 拖曳是在轉視角，不算點擊
    const rect = renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(pointer, camera);
    if (!raycaster.ray.intersectPlane(pickPlane, hit)) return;
    const c = Math.round(hit.x / CELL + (COLS - 1) / 2);
    const r = Math.round(hit.z / CELL + (ROWS - 1) / 2);
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return;
    onCellClick(r * COLS + c);
  });

  // ---------- 視窗大小改變時，調整畫布並讓整張桌子都看得到 ----------
  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w === 0 || h === 0) return;
    renderer.setSize(w, h);
    composer.setSize(w, h);
    camera.aspect = w / h;
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
    const distForWidth = 6.6 / Math.tan(hFov / 2);
    const distance = Math.min(Math.max(13, distForWidth), 58);
    camera.position.copy(CAMERA_DIR).multiplyScalar(distance);
    camera.updateProjectionMatrix();
    controls.update();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  // ---------- 每一格畫面的更新 ----------
  let lastTime = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    camera.position.sub(shake); // 先把上一格的震動還原，才不會越震越偏
    shake.set(0, 0, 0);
    if (tweens.length) {
      const running = tweens;
      const still = [];
      for (const tw of running) {
        tw.t += dt;
        const k = Math.min(1, tw.t / tw.duration);
        tw.update(ease(k));
        if (k >= 1) tw.resolve();
        else still.push(tw);
      }
      // 動畫途中若被清空（重新開始、掀桌），就不要把舊動畫放回去
      if (tweens === running) tweens = still;
    }
    if (flip) {
      flipTime += dt;
      // 慢動作：一開始正常速度爆開，接著放慢讓棋子在空中飛一下，再恢復正常速度
      let speed = 1;
      if (flipTime > 0.3 && flipTime <= 1.6) speed = 0.22;
      else if (flipTime > 1.6 && flipTime < 2.1) speed = 0.22 + ((flipTime - 1.6) / 0.5) * 0.78;
      flip.step(dt * speed);
      // 鏡頭震動：剛掀起來時最劇烈，之後逐漸平息
      const power = Math.max(0, 1 - flipTime / 0.9) * 0.5;
      shake.set((Math.random() - 0.5) * power, (Math.random() - 0.5) * power, (Math.random() - 0.5) * power);
      camera.position.add(shake);
      // 霓虹爆閃：掀桌瞬間整個畫面亮一下
      bloom.strength = BLOOM_NORMAL + Math.max(0, 1 - flipTime / 0.6) * 1.8;
    }
    controls.update();
    composer.render();
  });

  return { reset, setHighlights, setLastMove, animateFlip, animateMove, animateCapture, flipTable };
}
