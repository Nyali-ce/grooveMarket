'use strict';
/* ═══════════════════════════════════════════════
   GROOVE CASINO — client app.js
   Terminal → Casino transition + all 3 games
══════════════════════════════════════════════ */

// ── Config ────────────────────────────────────────
const CHIP_DENOMS = [
  { value: 500, color: '#7b2d8b', name: 'PURPLE' },
  { value: 100, color: '#1a1a2e', name: 'BLACK'  },
  { value:  25, color: '#1a7340', name: 'GREEN'  },
  { value:   5, color: '#c0392b', name: 'RED'    },
  { value:   1, color: '#8e9090', name: 'WHITE'  },
];

const SLOT_EMOJIS = { cherry:'🍒', lemon:'🍋', bell:'🔔', star:'⭐', diamond:'💎', seven:'7️⃣' };
const SLOT_LIST   = ['🍒','🍋','🔔','⭐','💎','7️⃣'];
const SLOT_NAMES  = ['cherry','lemon','bell','star','diamond','seven'];

// MUST match server.js WHEEL_SEGS exactly
const WHEEL_SEGS = [
  { label:'LOSE', mult:0, color:'#c0392b' },
  { label:'2×',   mult:2, color:'#27ae60' },
  { label:'LOSE', mult:0, color:'#922b21' },
  { label:'2×',   mult:2, color:'#2ecc71' },
  { label:'3×',   mult:3, color:'#f39c12' },
  { label:'2×',   mult:2, color:'#27ae60' },
  { label:'LOSE', mult:0, color:'#e74c3c' },
  { label:'PUSH', mult:1, color:'#2980b9' },
  { label:'5×',   mult:5, color:'#8e44ad' },
  { label:'2×',   mult:2, color:'#1e8449' },
  { label:'LOSE', mult:0, color:'#b03a2e' },
  { label:'PUSH', mult:1, color:'#2471a3' },
];

const ASCII_LOGO =
`  ██████╗ ██████╗  ██████╗  ██████╗ ██╗   ██╗███████╗
 ██╔════╝ ██╔══██╗██╔═══██╗██╔═══██╗██║   ██║██╔════╝
 ██║  ███╗██████╔╝██║   ██║██║   ██║██║   ██║█████╗  
 ██║   ██║██╔══██╗██║   ██║██║   ██║╚██╗ ██╔╝██╔══╝  
 ╚██████╔╝██║  ██║╚██████╔╝╚██████╔╝ ╚████╔╝ ███████╗
  ╚═════╝ ╚═╝  ╚═╝ ╚═════╝  ╚═════╝  ╚═══╝  ╚══════╝
  ┌──────────────────────────────────────────────────┐
  │          C A S I N O   v 2 . 0                   │
  └──────────────────────────────────────────────────┘`;

// ── State ─────────────────────────────────────────
let sock;
let player = null;
let balance = 0;
let sessCode = null;
let pendingCode = '';
let pendingNames = [];      // available player names for join flow
let selectedName = '';      // chosen name on onboard screen
let chipEntryValue = 500;

let coinChoice = null;
let bets = { coinflip: 50, slots: 50, wheel: 50 };
let busy = false;
let inputMode = 'menu';

// Three.js
let scene3, cam3, rend3, threeChips = [], threeParticles, pVelocities;
let t3 = 0;

// Slots
let slotIntervals = [null, null, null];

// Wheel
let wheelAngle = 0;

// ═══════════════════════════════════════════════════
//  INIT
// ═══════════════════════════════════════════════════
window.addEventListener('load', () => {
  document.getElementById('ascii-logo').textContent = ASCII_LOGO;
  initMatrix('matrix-canvas');
  initSocket();
  const ti = document.getElementById('terminal-input');
  ti.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const v = ti.value.trim();
      ti.value = '';
      if (v) handleTermInput(v);
    }
  });
  ti.focus();
});

// ═══════════════════════════════════════════════════
//  SOCKET
// ═══════════════════════════════════════════════════
function initSocket() {
  sock = io();

  sock.on('connect', () => {
    tPrint('<span class="t-success">[ CONNECTED ] System online.</span>');
    showMenu();
  });

  sock.on('session-created', ({ code, playerNames }) => {
    sessCode = code;
    inputMode = 'admin';
    tPrint('');
    tPrint('<span class="t-success">══════════════════════════════════════</span>');
    tPrint('<span class="t-success">   SESSION CREATED  ✓</span>');
    tPrint('<span class="t-success">══════════════════════════════════════</span>');
    tPrint(`<span class="t-info">Players: ${playerNames.join(', ')}</span>`);
    tPrint('<span class="t-dim">Share this code:</span>');
    tPrint(`<span class="t-code">${code}</span>`);
    tPrint('<span class="t-dim">Commands: ADD &lt;name&gt;  |  BOARD</span>');
    renderAdminTable([]);
    enableTInput();
    enableTInput();
  });

  sock.on('player-names-updated', ({ playerNames }) => {
    tPrint(`<span class="t-success">[+] Player list: ${playerNames.join(', ')}</span>`);
    enableTInput();
  });

  sock.on('player-names-list', ({ code, available }) => {
    const inCasino = !document.getElementById('casino-screen').classList.contains('hidden');
    if (!available.length) {
      if (inCasino) {
        alert('All player slots are taken.');
      } else {
        tPrint('<span class="t-error">All players have already joined.</span>');
        enableTInput();
      }
      return;
    }
    pendingNames = available;
    pendingCode  = code;
    if (inCasino) {
      showOnboardScreen();
    } else {
      transitionToCasino(true);
    }
  });

  sock.on('player-joined', ({ player: p, playerCount }) => {
    tPrint(`<span class="t-success">[+] ${p.name} joined (${playerCount} in session)</span>`);
  });

  sock.on('player-list', ({ players }) => {
    renderAdminTable(players);
  });

  sock.on('joined-session', data => {
    player  = data.player;
    balance = player.balance;
    sessCode = data.sessionCode;
    showCasinoGame();
  });

  sock.on('game-result', result => {
    balance = result.newBalance;
    handleResult(result);
  });

  sock.on('leaderboard', ({ players, code }) => {
    renderLeaderboard(players, code);
  });

  sock.on('leaderboard-update', ({ players, code }) => {
    // Live update — only if leaderboard overlay is open
    const ov = document.getElementById('leaderboard-overlay');
    if (!ov.classList.contains('hidden')) renderLeaderboard(players, code);
  });

  sock.on('err', ({ msg }) => {
    tPrint(`<span class="t-error">✖  ${msg}</span>`);
    enableTInput();
  });
}

// ═══════════════════════════════════════════════════
//  TERMINAL
// ═══════════════════════════════════════════════════
function tPrint(html) {
  const out = document.getElementById('terminal-output');
  const s = document.createElement('span');
  s.className = 't-line'; s.innerHTML = html;
  out.appendChild(s);
  out.scrollTop = out.scrollHeight;
}

function showMenu() {
  inputMode = 'menu';
  tPrint('');
  tPrint('<span class="t-cmd">  ┌────────────────────────────────────┐</span>');
  tPrint('<span class="t-cmd">  │  [1]  CREATE SESSION  (admin)      │</span>');
  tPrint('<span class="t-cmd">  │  [2]  JOIN  SESSION   (player)     │</span>');
  tPrint('<span class="t-cmd">  │  [3]  LEADERBOARD                  │</span>');
  tPrint('<span class="t-cmd">  └────────────────────────────────────┘</span>');
  tPrint('');
  enableTInput();
}

function enableTInput() {
  const inp = document.getElementById('terminal-input');
  inp.disabled = false; inp.focus();
}
function disableTInput() { document.getElementById('terminal-input').disabled = true; }

function handleTermInput(val) {
  tPrint(`<span class="t-echo">▶ ${val}</span>`);

  if (inputMode === 'menu') {
    if (val === '1' || /^cre/i.test(val)) {
      inputMode = 'create-names';
      tPrint('<span class="t-info">Enter player names (comma-separated):</span>');
      tPrint('<span class="t-dim">Example: Alice, Bob, Charlie, Dave</span>');
    } else if (val === '2' || /^jo/i.test(val)) {
      inputMode = 'join-code';
      tPrint('<span class="t-info">Enter the session code:</span>');
    } else if (val === '3' || /^lea/i.test(val) || /^board/i.test(val)) {
      if (sessCode) {
        window.open(`/leaderboard?code=${sessCode}`, '_blank');
      } else {
        inputMode = 'lb-code';
        tPrint('<span class="t-info">Enter session code for leaderboard:</span>');
      }
    } else {
      tPrint('<span class="t-error">Type 1, 2, or 3</span>');
    }

  } else if (inputMode === 'create-names') {
    const names = val.split(',').map(n => n.trim()).filter(Boolean);
    if (!names.length) { tPrint('<span class="t-error">Enter at least one name.</span>'); return; }
    disableTInput();
    tPrint(`<span class="t-dim">Creating session for: ${names.join(', ')}…</span>`);
    sock.emit('create-session', { playerNames: names });

  } else if (inputMode === 'join-code') {
    disableTInput();
    tPrint('<span class="t-dim">Fetching session…</span>');
    sock.emit('get-player-names', { code: val.toUpperCase() });

  } else if (inputMode === 'lb-code') {
    const code = val.trim().toUpperCase();
    window.open(`/leaderboard?code=${code}`, '_blank');
    inputMode = 'menu';
    enableTInput();

  } else if (inputMode === 'admin') {
    const addMatch = val.match(/^add\s+(.+)/i);
    if (addMatch) {
      sock.emit('add-player-name', { name: addMatch[1].trim() });
      enableTInput();
    } else if (/^board$/i.test(val)) {
      if (sessCode) window.open(`/leaderboard?code=${sessCode}`, '_blank');
    } else {
      tPrint('<span class="t-dim">Commands: ADD &lt;name&gt;  |  BOARD</span>');
    }
  }
}

function chipBreakdown(amount) {
  const parts = []; let rem = amount;
  for (const d of CHIP_DENOMS) {
    if (rem >= d.value) { const n = Math.floor(rem / d.value); parts.push(`${n}×$${d.value}`); rem -= n * d.value; }
  }
  return parts.join(' ') || '—';
}

function renderAdminTable(players) {
  const old = document.getElementById('t-admin-table');
  if (old) old.remove();
  const out = document.getElementById('terminal-output');
  const wrap = document.createElement('div');
  wrap.id = 't-admin-table';
  if (!players.length) {
    wrap.innerHTML = '<span class="t-line t-dim">(no players yet…)</span>';
  } else {
    const tbl = document.createElement('table');
    tbl.className = 't-table';
    tbl.innerHTML = `<thead><tr><th>NAME</th><th>CHIPS</th><th>BREAKDOWN</th><th>P/L</th></tr></thead>
    <tbody>${players.map(p => {
      const pl = p.balance - p.startingBalance;
      return `<tr><td>${p.name}</td><td>${p.balance}</td>
        <td style="font-size:10px">${chipBreakdown(p.balance)}</td>
        <td style="color:${pl>=0?'#0f0':'#f44'}">${pl>=0?'+':''}${pl}</td></tr>`;
    }).join('')}</tbody>`;
    wrap.appendChild(tbl);
  }
  out.appendChild(wrap);
  out.scrollTop = out.scrollHeight;
}

// Matrix rain ─────────────────────────────────────
function initMatrix(canvasId) {
  const canvas = document.getElementById(canvasId);
  const ctx    = canvas.getContext('2d');
  const chars  = 'アイウエオカキクケコサシスセソ0123456789ABCDEF$#@!%^&*';
  let drops    = [];

  function resize() {
    canvas.width  = window.innerWidth;
    canvas.height = window.innerHeight;
    drops = Array.from({ length: Math.floor(canvas.width / 13) }, () => Math.random() * -60);
  }
  resize();
  window.addEventListener('resize', resize);

  setInterval(() => {
    ctx.fillStyle = 'rgba(0,0,0,.05)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = '13px monospace';
    drops.forEach((y, i) => {
      ctx.fillStyle = `rgba(0,255,65,${.3 + Math.random() * .6})`;
      ctx.fillText(chars[Math.floor(Math.random() * chars.length)], i * 13, y * 13);
      if (y * 13 > canvas.height && Math.random() > .975) drops[i] = 0;
      drops[i] += .55;
    });
  }, 38);
}

// ═══════════════════════════════════════════════════
//  CASINO TRANSITION
// ═══════════════════════════════════════════════════
function transitionToCasino(showOnboard) {
  const ts = document.getElementById('terminal-screen');
  ts.classList.add('fading');
  setTimeout(() => {
    ts.classList.add('hidden');
    const cs = document.getElementById('casino-screen');
    cs.classList.remove('hidden');
    initThreeJS();
    // Init wheel immediately so it looks nice
    drawWheel(0);
    if (showOnboard) showOnboardScreen();
    setTimeout(() => cs.classList.add('visible'), 60);
  }, 850);
}

function showOnboardScreen() {
  document.querySelectorAll('.c-screen').forEach(s => s.classList.add('hidden'));
  const scr = document.getElementById('screen-onboard');
  scr.classList.remove('hidden');

  document.getElementById('player-name-tag').textContent = '';
  document.getElementById('balance-chips').textContent   = '?';
  document.getElementById('logout-btn').style.display = 'none';

  // Render name buttons
  const nb = document.getElementById('name-buttons');
  nb.innerHTML = '';
  pendingNames.forEach(name => {
    const btn = document.createElement('button');
    btn.className = 'name-select-btn';
    btn.textContent = name;
    btn.onclick = () => selectPlayerName(name);
    nb.appendChild(btn);
  });
  document.getElementById('chips-entry').classList.add('hidden');
}

function selectPlayerName(name) {
  selectedName = name;
  chipEntryValue = 500;
  document.querySelectorAll('.name-select-btn').forEach(b => {
    b.classList.toggle('selected', b.textContent === name);
  });
  document.getElementById('chip-count-display').textContent = chipEntryValue;
  document.getElementById('chips-entry').classList.remove('hidden');
  document.getElementById('chips-entry').scrollIntoView({ behavior: 'smooth' });
}

function setChipPreset(n) {
  chipEntryValue = n;
  document.getElementById('chip-count-display').textContent = n;
  document.querySelectorAll('#chips-presets .bet-chip').forEach(b => {
    b.classList.toggle('active', parseInt(b.textContent) === n);
  });
}

function logoutPlayer() {
  document.getElementById('logout-modal').classList.remove('hidden');
}
function confirmLogout() {
  document.getElementById('logout-modal').classList.add('hidden');
  const cs = document.getElementById('casino-screen');
  cs.classList.add('fading-out');
  setTimeout(() => {
    sock.emit('leave-session', { code: sessCode });
    player = null; balance = 0; selectedName = '';
    cs.classList.remove('fading-out');
  }, 500);
}
function cancelLogout() {
  document.getElementById('logout-modal').classList.add('hidden');
}

function adjustBet(game, delta) {
  const newBet = Math.max(1, Math.min(balance, (bets[game] || 1) + delta));
  bets[game] = newBet;
  const prefix = { coinflip:'cf', slots:'sl', wheel:'wh' }[game];
  document.getElementById(prefix + '-bet').textContent = newBet;
  const row = document.getElementById('bet-row-' + game);
  if (row) row.querySelectorAll('.bet-chip:not(.allin)').forEach(b => {
    b.classList.toggle('active', parseInt(b.textContent) === newBet);
  });
}


function adjustChips(delta) {
  chipEntryValue = Math.max(1, chipEntryValue + delta);
  document.getElementById('chip-count-display').textContent = chipEntryValue;
}

function confirmJoin() {
  if (!selectedName) return;
  sock.emit('join-session', { code: pendingCode, name: selectedName, balance: chipEntryValue });
}

function showCasinoGame() {
  document.getElementById('player-name-tag').textContent = player.name.toUpperCase();
  document.getElementById('balance-chips').textContent   = balance;
  document.getElementById('logout-btn').style.display = '';
  document.querySelectorAll('.c-screen').forEach(s => s.classList.add('hidden'));
  document.getElementById('screen-select').classList.remove('hidden');
}

function updateBalDisplay() {
  const el = document.getElementById('balance-chips');
  el.textContent = balance;
  el.classList.remove('bump');
  void el.offsetWidth;
  el.classList.add('bump');
  setTimeout(() => el.classList.remove('bump'), 220);
}

// ═══════════════════════════════════════════════════
//  THREE.JS SCENE
// ═══════════════════════════════════════════════════
function initThreeJS() {
  const canvas = document.getElementById('three-canvas');
  scene3 = new THREE.Scene();
  scene3.background = new THREE.Color(0x060612);
  scene3.fog = new THREE.FogExp2(0x060612, 0.032);

  cam3 = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, .1, 100);
  cam3.position.set(0, 7, 12); cam3.lookAt(0, 0, 0);

  rend3 = new THREE.WebGLRenderer({ canvas, antialias: true });
  rend3.setSize(innerWidth, innerHeight);
  rend3.setPixelRatio(Math.min(devicePixelRatio, 2));
  rend3.shadowMap.enabled = true;
  rend3.shadowMap.type = THREE.PCFSoftShadowMap;

  window.addEventListener('resize', () => {
    cam3.aspect = innerWidth / innerHeight;
    cam3.updateProjectionMatrix();
    rend3.setSize(innerWidth, innerHeight);
  });

  // ── Lights ──────────────────────────────────────
  scene3.add(new THREE.AmbientLight(0x1a1a3a, 3));

  // Main overhead spot
  const spot = new THREE.SpotLight(0xfff0d0, 4);
  spot.position.set(0, 14, 4);
  spot.angle = Math.PI / 5; spot.penumbra = .45;
  spot.castShadow = true; spot.shadow.mapSize.width = 1024;
  scene3.add(spot);

  // Warm amber fill (left)
  const warm = new THREE.PointLight(0xff8c30, 1.8, 20);
  warm.position.set(-8, 6, 2); scene3.add(warm);

  // Cool blue rim (right)
  const cool = new THREE.PointLight(0x3060ff, 1.4, 18);
  cool.position.set(8, 5, -3); scene3.add(cool);

  // Purple accent (back)
  const purp = new THREE.PointLight(0x8844cc, 1.0, 14);
  purp.position.set(0, 4, -7); scene3.add(purp);

  // ── Table ────────────────────────────────────────
  const tableMat = new THREE.MeshLambertMaterial({ color: 0x0c1e10 });
  const tableBox = new THREE.Mesh(new THREE.BoxGeometry(20, .16, 14), tableMat);
  tableBox.position.y = -.08; tableBox.receiveShadow = true;
  scene3.add(tableBox);

  // Felt surface
  const felt = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 11),
    new THREE.MeshLambertMaterial({ color: 0x1a5c2a })
  );
  felt.rotation.x = -Math.PI / 2; felt.position.y = .01;
  felt.receiveShadow = true; scene3.add(felt);

  // Felt inner lighter oval
  const feltInner = new THREE.Mesh(
    new THREE.PlaneGeometry(13, 8.5),
    new THREE.MeshLambertMaterial({ color: 0x1f6b31 })
  );
  feltInner.rotation.x = -Math.PI / 2; feltInner.position.y = .015;
  scene3.add(feltInner);

  // Gold trim strips
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xc9a84c, metalness: .9, roughness: .15 });
  [
    [0, 0, -5.5, 16, .05, .12],
    [0, 0,  5.5, 16, .05, .12],
    [-8, 0, 0, .12, .05, 11],
    [ 8, 0, 0, .12, .05, 11],
  ].forEach(([x,y,z,w,h,d]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), goldMat);
    m.position.set(x, y+.04, z); scene3.add(m);
  });

  // ── Decorative chips (scattered) ────────────────
  const cColors = [0x8e44ad, 0x111122, 0x1a7340, 0xc0392b, 0x909090];
  threeChips = [];
  for (let i = 0; i < 22; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: cColors[i % cColors.length], metalness: .2, roughness: .65
    });
    const chip = new THREE.Mesh(new THREE.CylinderGeometry(.3, .3, .06, 32), mat);
    chip.position.set(
      (Math.random() - .5) * 12,
      .06,   // sits ON the table surface — no clipping
      (Math.random() - .5) * 7
    );
    chip.rotation.y = Math.random() * Math.PI * 2;
    chip.castShadow = true;
    scene3.add(chip);
    threeChips.push({ m: chip, rs: (Math.random() - .5) * .005, fo: Math.random() * Math.PI * 2, fs: .4 + Math.random() * .4 });
  }

  // ── Chip stacks ──────────────────────────────────
  const stackPositions = [[-4.5, -2.5], [4.5, -2.5], [-4.5, 2.5], [4.5, 2.5]];
  stackPositions.forEach(([sx, sz]) => {
    const col = cColors[Math.floor(Math.random() * cColors.length)];
    const mat = new THREE.MeshStandardMaterial({ color: col, metalness: .2, roughness: .6 });
    const count = 3 + Math.floor(Math.random() * 5);
    for (let k = 0; k < count; k++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(.3, .3, .06, 32), mat);
      c.position.set(sx + (Math.random() - .5) * .1, .06 + k * .065, sz + (Math.random() - .5) * .1);
      c.castShadow = true; scene3.add(c);
    }
  });

  // ── Playing cards ────────────────────────────────
  const cardMat = new THREE.MeshLambertMaterial({ color: 0xf5f0e8 });
  const cardBack = new THREE.MeshLambertMaterial({ color: 0x1a3a8a });
  for (let i = 0; i < 8; i++) {
    const card = new THREE.Mesh(
      new THREE.BoxGeometry(.85, .008, 1.25),
      [cardMat, cardMat, cardMat, cardMat, cardMat, cardBack]
    );
    card.position.set(
      (Math.random() - .5) * 10,
      .005,
      (Math.random() - .5) * 6
    );
    card.rotation.y = Math.random() * Math.PI * 2;
    scene3.add(card);
  }

  // ── Gold particles ───────────────────────────────
  const PC = 220;
  const pos = new Float32Array(PC * 3);
  pVelocities = [];
  for (let i = 0; i < PC; i++) {
    pos[i*3]   = (Math.random() - .5) * 18;
    pos[i*3+1] = Math.random() * 10;
    pos[i*3+2] = (Math.random() - .5) * 14;
    pVelocities.push({ y: .007 + Math.random() * .015, x: (Math.random() - .5) * .004 });
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  threeParticles = new THREE.Points(pGeo,
    new THREE.PointsMaterial({ color: 0xffd700, size: .08, transparent: true, opacity: .35 }));
  scene3.add(threeParticles);

  animateThree();
}

function animateThree() {
  requestAnimationFrame(animateThree);
  t3 += .016;

  threeChips.forEach(c => {
    c.m.rotation.y += c.rs;
    // gentle hover — stays above table
    c.m.position.y = .06 + Math.sin(t3 * c.fs + c.fo) * .015;
  });

  const pa = threeParticles.geometry.attributes.position;
  for (let i = 0; i < 220; i++) {
    pa.array[i*3]   += pVelocities[i].x;
    pa.array[i*3+1] += pVelocities[i].y;
    if (pa.array[i*3+1] > 10) {
      pa.array[i*3+1] = 0;
      pa.array[i*3]   = (Math.random() - .5) * 18;
      pa.array[i*3+2] = (Math.random() - .5) * 14;
    }
  }
  pa.needsUpdate = true;
  rend3.render(scene3, cam3);
}

// ═══════════════════════════════════════════════════
//  GAME SELECT
// ═══════════════════════════════════════════════════
function selectGame(game) {
  document.querySelectorAll('.c-screen').forEach(s => s.classList.add('hidden'));
  document.getElementById('screen-' + game).classList.remove('hidden');
  if (game === 'wheel') drawWheel(wheelAngle);
}

function backToSelect() {
  slotIntervals.forEach((iv, i) => { clearInterval(iv); slotIntervals[i] = null; });
  coinChoice = null; busy = false;
  document.querySelectorAll('.choice-btn').forEach(b => b.classList.remove('selected'));
  document.querySelectorAll('.bet-chip').forEach(b => b.classList.remove('active'));
  ['cf','sl','wh'].forEach(p => {
    const btn = document.getElementById(p + '-play');
    if (btn) btn.disabled = false;
  });
  document.querySelectorAll('.c-screen').forEach(s => s.classList.add('hidden'));
  document.getElementById('screen-select').classList.remove('hidden');
}

// ═══════════════════════════════════════════════════
//  BET MANAGEMENT
// ═══════════════════════════════════════════════════
function quickBet(game, amt) {
  const actual = Math.min(amt, balance);
  bets[game] = actual;
  const prefix = { coinflip:'cf', slots:'sl', wheel:'wh' }[game];
  document.getElementById(prefix + '-bet').textContent = actual;
  const row = document.getElementById('bet-row-' + game);
  if (!row) return;
  row.querySelectorAll('.bet-chip:not(.allin)').forEach(b => {
    b.classList.toggle('active', parseInt(b.textContent) === actual);
  });
}

function allIn(game) {
  bets[game] = balance;
  const prefix = { coinflip:'cf', slots:'sl', wheel:'wh' }[game];
  document.getElementById(prefix + '-bet').textContent = balance;
  const row = document.getElementById('bet-row-' + game);
  if (row) row.querySelectorAll('.bet-chip').forEach(b => {
    b.classList.toggle('active', b.classList.contains('allin'));
  });
}

// ═══════════════════════════════════════════════════
//  COIN FLIP
// ═══════════════════════════════════════════════════
function pickSide(side) {
  coinChoice = side;
  document.getElementById('btn-heads').classList.toggle('selected', side === 'heads');
  document.getElementById('btn-tails').classList.toggle('selected', side === 'tails');
}

function playCoinFlip() {
  if (busy) return;
  if (!coinChoice) { alert('Pick HEADS or TAILS first!'); return; }
  if (!bets.coinflip || bets.coinflip > balance) { alert('Set a valid bet!'); return; }
  busy = true;
  document.getElementById('cf-play').disabled = true;
  const coin = document.getElementById('coin');
  coin.className = '';
  void coin.offsetWidth;
  coin.classList.add('spinning');
  sock.emit('play-game', { game:'coinflip', bet: bets.coinflip, params:{ choice: coinChoice } });
}

// ═══════════════════════════════════════════════════
//  SLOTS — clean face animation
// ═══════════════════════════════════════════════════
function spinReel(r) {
  const face = document.getElementById('rf' + r);
  face.classList.add('spin-blur');
  slotIntervals[r] = setInterval(() => {
    face.textContent = SLOT_LIST[Math.floor(Math.random() * SLOT_LIST.length)];
  }, 80);
}

function stopReelAt(r, symName, onDone) {
  clearInterval(slotIntervals[r]);
  slotIntervals[r] = null;
  const face = document.getElementById('rf' + r);
  face.classList.remove('spin-blur');
  face.textContent = SLOT_EMOJIS[symName];
  face.classList.add('reel-land');
  setTimeout(() => {
    face.classList.remove('reel-land');
    if (onDone) onDone();
  }, 380);
}

function playSlots() {
  if (busy) return;
  if (!bets.slots || bets.slots > balance) { alert('Set a valid bet!'); return; }
  busy = true;
  document.getElementById('sl-play').disabled = true;
  for (let r = 0; r < 3; r++) spinReel(r);
  sock.emit('play-game', { game:'slots', bet: bets.slots, params:{} });
}

// ═══════════════════════════════════════════════════
//  WHEEL — synced to server segIndex
// ═══════════════════════════════════════════════════
function drawWheel(angle) {
  const c = document.getElementById('wheel-canvas');
  if (!c) return;
  const ctx = c.getContext('2d');
  const cx = 150, cy = 150, r = 138;
  const segA = (Math.PI * 2) / WHEEL_SEGS.length;
  ctx.clearRect(0, 0, 300, 300);

  // Outer gold ring
  ctx.beginPath(); ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
  ctx.fillStyle = '#c9a84c'; ctx.fill();

  WHEEL_SEGS.forEach((seg, i) => {
    const sa = angle + i * segA - Math.PI / 2;
    const ea = sa + segA;
    ctx.beginPath();
    ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, sa, ea); ctx.closePath();
    ctx.fillStyle = seg.color; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 2; ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(sa + segA / 2);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 14px Rajdhani, Arial';
    ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 4;
    ctx.fillText(seg.label, r - 8, 5);
    ctx.restore();
  });

  // Center cap
  ctx.beginPath(); ctx.arc(cx, cy, 18, 0, Math.PI * 2);
  ctx.fillStyle = '#0a0a1a'; ctx.fill();
  ctx.strokeStyle = '#c9a84c'; ctx.lineWidth = 3; ctx.stroke();
}

function animateWheelToSegment(segIndex, onDone) {
  const segA = (Math.PI * 2) / WHEEL_SEGS.length;
  // Reset to 0 then spin to exact landing position
  wheelAngle = 0;
  const fullSpins = 5 + Math.floor(Math.random() * 3);
  // At finalAngle: segment segIndex centered under pointer (top of wheel)
  const finalAngle = fullSpins * 2 * Math.PI - (segIndex + 0.5) * segA;

  const startTime = performance.now();
  const dur = 3400;

  function frame(now) {
    const elapsed = now - startTime;
    const prog = Math.min(elapsed / dur, 1);
    const ease = 1 - Math.pow(1 - prog, 4); // quartic ease-out
    wheelAngle = finalAngle * ease;
    drawWheel(wheelAngle);
    if (prog < 1) {
      requestAnimationFrame(frame);
    } else {
      wheelAngle = finalAngle % (Math.PI * 2);
      onDone();
    }
  }
  requestAnimationFrame(frame);
}

function playWheel() {
  if (busy) return;
  if (!bets.wheel || bets.wheel > balance) { alert('Set a valid bet!'); return; }
  busy = true;
  document.getElementById('wh-play').disabled = true;
  sock.emit('play-game', { game:'wheel', bet: bets.wheel, params:{} });
  // Animation starts in handleResult once segIndex is known
}

// ═══════════════════════════════════════════════════
//  RESULT HANDLER
// ═══════════════════════════════════════════════════
function handleResult(data) {
  const { game, res } = data;

  if (game === 'coinflip') {
    const coin = document.getElementById('coin');
    coin.addEventListener('animationend', () => {
      coin.className = res.face === 'heads' ? 'show-heads' : 'show-tails';
      updateBalDisplay();
      setTimeout(() => { busy = false; showResult(data); }, 400);
    }, { once: true });

  } else if (game === 'slots') {
    const stopTimes = [600, 1100, 1600];
    res.reels.forEach((sym, i) => {
      setTimeout(() => {
        stopReelAt(i, sym, i === 2 ? () => {
          updateBalDisplay();
          setTimeout(() => { busy = false; showResult(data); }, 300);
        } : null);
      }, stopTimes[i]);
    });

  } else if (game === 'wheel') {
    animateWheelToSegment(res.segIndex, () => {
      updateBalDisplay();
      setTimeout(() => { busy = false; showResult(data); }, 400);
    });
  }
}

function showResult(data) {
  const { game, bet, res, diff, chips, action, newBalance } = data;
  const overlay  = document.getElementById('result-overlay');
  const emojiEl  = document.getElementById('res-emoji');
  const titleEl  = document.getElementById('res-title');
  const subEl    = document.getElementById('res-sub');
  const bankAct  = document.getElementById('bank-action-label');
  const bankList = document.getElementById('bank-chips-list');
  const resBal   = document.getElementById('res-balance');

  let isWin = false, isPush = false;

  if (game === 'coinflip') {
    isWin = res.win;
    emojiEl.textContent = isWin ? '🏆' : '💸';
    titleEl.textContent = isWin ? 'YOU WIN!' : 'YOU LOSE';
    subEl.textContent   = isWin ? `+${bet} chips` : `-${bet} chips`;

  } else if (game === 'slots') {
    isWin = res.win;
    emojiEl.textContent = res.mult >= 10 ? '🎉' : isWin ? '🎰' : '💸';
    titleEl.textContent = isWin ? (res.mult >= 3 ? `${res.mult}× JACKPOT!` : 'YOU WIN!') : 'NO MATCH';
    subEl.textContent   = isWin ? `+${res.payout} chips` : `-${bet} chips`;

  } else if (game === 'wheel') {
    isPush = res.push;
    isWin  = res.win;
    emojiEl.textContent = isWin ? '🎡' : isPush ? '↔️' : '💸';
    titleEl.textContent = isWin ? `${res.seg.label} — WIN!` : isPush ? 'PUSH' : 'LOSE';
    subEl.textContent   = isWin ? `+${Math.abs(diff)} chips` : isPush ? 'No change' : `-${bet} chips`;
  }

  titleEl.className = isWin ? 'win' : isPush ? 'push' : 'lose';

  if (action === 'NONE' || diff === 0) {
    bankAct.textContent   = '';
    bankAct.className     = '';
    bankList.innerHTML    = '<div class="no-bank">✓ No bank trip needed</div>';
  } else {
    bankAct.textContent  = action === 'COLLECT' ? '⬇ COLLECT FROM BANK' : '⬆ RETURN TO BANK';
    bankAct.className    = action === 'COLLECT' ? 'collect' : 'ret';
    bankList.innerHTML   = chips.map(c => {
      const d = CHIP_DENOMS.find(x => x.value === c.value) || { color:'#888', name:'CHIP' };
      return `<div class="chip-row">
        <div class="chip-dot" style="background:${d.color}"></div>
        <div class="chip-info">
          <div class="chip-denom">$${c.value}</div>
          <div class="chip-name">${d.name}</div>
        </div>
        <div class="chip-qty">×${c.count}</div>
      </div>`;
    }).join('');
  }

  resBal.textContent = `Balance: ${newBalance} chips`;
  overlay.classList.remove('hidden');
}

function closeResult() {
  document.getElementById('result-overlay').classList.add('hidden');
  backToSelect();
  updateBalDisplay();
}

// ═══════════════════════════════════════════════════
//  LEADERBOARD
// ═══════════════════════════════════════════════════
function openLeaderboard() {
  if (sessCode) {
    sock.emit('get-leaderboard', { code: sessCode });
  } else {
    // Show overlay with code input
    const ov = document.getElementById('leaderboard-overlay');
    ov.classList.remove('hidden');
    document.getElementById('lb-content').innerHTML = '<div class="lb-waiting">Enter session code above</div>';
    document.getElementById('lb-code-label').textContent = '';
    const inputRow = document.getElementById('lb-input-row');
    inputRow.classList.remove('hidden');
    const inp = document.getElementById('lb-code-input');
    inp.value = ''; inp.disabled = false;
    inp.onkeydown = e => {
      if (e.key === 'Enter' && inp.value.trim()) {
        inp.disabled = true;
        sock.emit('get-leaderboard', { code: inp.value.trim().toUpperCase() });
      }
    };
    inp.focus();
  }
}

function renderLeaderboard(players, code) {
  const ov = document.getElementById('leaderboard-overlay');
  ov.classList.remove('hidden');
  document.getElementById('lb-input-row').classList.add('hidden');
  document.getElementById('lb-code-label').textContent = `SESSION: ${code}`;

  if (!players.length) {
    document.getElementById('lb-content').innerHTML = '<div class="lb-waiting">No players have joined yet.</div>';
    return;
  }

  let html = '';
  players.forEach((p, idx) => {
    const gains = p.casinoGains || 0;
    const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
    const sign  = gains >= 0 ? '+' : '';
    const cls   = gains >= 0 ? 'lb-pos' : 'lb-neg';
    html += `<div class="lb-row ${idx === 0 ? 'lb-top' : ''}">
      <span class="lb-rank">${medal}</span>
      <span class="lb-name">${p.name}</span>
      <span class="lb-pl ${cls}" style="font-size:clamp(22px,3vw,36px)">${sign}${gains}</span>
    </div>`;
  });
  document.getElementById('lb-content').innerHTML = html;
}

function closeLeaderboard() {
  document.getElementById('leaderboard-overlay').classList.add('hidden');
  const inp = document.getElementById('lb-code-input');
  inp.value = ''; inp.disabled = false;
  if (!document.getElementById('terminal-screen').classList.contains('hidden')) {
    inputMode = 'menu';
    showMenu();
  }
}
