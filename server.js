'use strict';
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(__dirname, { index: 'index.html' }));

const sessions = new Map();

function genCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

const DENOMS = [500, 100, 25, 5, 1];
function chipsFor(amount) {
  const result = [];
  let rem = Math.abs(Math.round(amount));
  for (const d of DENOMS) {
    if (rem >= d) {
      const n = Math.floor(rem / d);
      result.push({ value: d, count: n });
      rem -= n * d;
    }
  }
  return result;
}

// ─── Game logic ────────────────────────────────────────────────────────────────

// Coin flip — 55% win
function coinFlip(bet, choice) {
  const win = Math.random() < 0.55;
  const face = win ? choice : (choice === 'heads' ? 'tails' : 'heads');
  return { win, face, payout: win ? bet : -bet };
}

// Slots — ~38% win rate; when winning: 80% 2-matches, 20% 3-matches
const SLOT_SYMS    = ['cherry', 'lemon', 'bell', 'star', 'diamond', 'seven'];
const SLOT_WEIGHTS = [30, 25, 20, 15, 7, 3];
const SLOT_3X      = { cherry: 2, lemon: 3, bell: 5, star: 8, diamond: 15, seven: 25 };

function weightedSym() {
  const total = SLOT_WEIGHTS.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < SLOT_SYMS.length; i++) {
    r -= SLOT_WEIGHTS[i];
    if (r <= 0) return SLOT_SYMS[i];
  }
  return SLOT_SYMS[0];
}

function slots(bet) {
  const forceWin = Math.random() < 0.38;
  let reels;
  if (forceWin) {
    const sym = SLOT_SYMS[Math.floor(Math.random() * SLOT_SYMS.length)];
    if (Math.random() < 0.20) {
      reels = [sym, sym, sym];
    } else {
      reels = [weightedSym(), weightedSym(), weightedSym()];
      const pos = Math.floor(Math.random() * 3);
      reels[pos] = sym;
      reels[(pos + 1) % 3] = sym;
    }
  } else {
    do { reels = [weightedSym(), weightedSym(), weightedSym()]; }
    while (reels[0] === reels[1] && reels[1] === reels[2]);
  }

  let payout = 0, win = false, mult = 0;
  if (reels[0] === reels[1] && reels[1] === reels[2]) {
    mult = SLOT_3X[reels[0]]; payout = bet * mult; win = true;
  } else if (reels[0] === reels[1] || reels[1] === reels[2] || reels[0] === reels[2]) {
    mult = 1; payout = bet; win = true;
  } else {
    payout = -bet;
  }
  return { win, reels, payout, mult };
}

// Wheel — LOSE×4, PUSH×2, 2×4, 3×1, 5×1 → 50% profit chance, 67% no-loss
const WHEEL_SEGS = [
  { label: 'LOSE', mult: 0, color: '#c0392b' },
  { label: '2×',   mult: 2, color: '#27ae60' },
  { label: 'LOSE', mult: 0, color: '#922b21' },
  { label: '2×',   mult: 2, color: '#2ecc71' },
  { label: '3×',   mult: 3, color: '#f39c12' },
  { label: '2×',   mult: 2, color: '#27ae60' },
  { label: 'LOSE', mult: 0, color: '#e74c3c' },
  { label: 'PUSH', mult: 1, color: '#2980b9' },
  { label: '5×',   mult: 5, color: '#8e44ad' },
  { label: '2×',   mult: 2, color: '#1e8449' },
  { label: 'LOSE', mult: 0, color: '#b03a2e' },
  { label: 'PUSH', mult: 1, color: '#2471a3' },
];

function wheel(bet) {
  const idx = Math.floor(Math.random() * WHEEL_SEGS.length);
  const seg = WHEEL_SEGS[idx];
  const payout = seg.mult === 0 ? -bet : seg.mult === 1 ? 0 : bet * (seg.mult - 1);
  return { segIndex: idx, seg, payout, win: seg.mult > 1, push: seg.mult === 1 };
}

// ─── Socket.io ─────────────────────────────────────────────────────────────────
io.on('connection', (socket) => {

  socket.on('create-session', ({ playerNames }) => {
    const names = (Array.isArray(playerNames) ? playerNames : [])
      .map(n => String(n).trim()).filter(Boolean);
    if (!names.length) { socket.emit('err', { msg: 'Enter at least one player name.' }); return; }

    let code;
    do { code = genCode(); } while (sessions.has(code));

    sessions.set(code, {
      code,
      admin: socket.id,
      players: new Map(),
      playerNames: names,
      takenNames: new Set(),
    });
    socket.join('s:' + code);
    socket.data.isAdmin = true;
    socket.data.code = code;
    socket.emit('session-created', { code, playerNames: names });
  });

  socket.on('add-player-name', ({ name }) => {
    const code = socket.data.code;
    if (!code) return;
    const sess = sessions.get(code);
    if (!sess || sess.admin !== socket.id) return;
    const clean = String(name || '').trim();
    if (!clean || sess.playerNames.includes(clean)) return;
    sess.playerNames.push(clean);
    socket.emit('player-names-updated', { playerNames: sess.playerNames });
  });

  socket.on('get-player-names', ({ code }) => {
    code = String(code || '').toUpperCase().trim();
    const sess = sessions.get(code);
    if (!sess) { socket.emit('err', { msg: 'Session not found.' }); return; }
    const available = sess.playerNames.filter(n => !sess.takenNames.has(n));
    socket.emit('player-names-list', { code, playerNames: sess.playerNames, available });
  });

  socket.on('join-session', ({ code, name, balance }) => {
    code = String(code || '').toUpperCase().trim();
    const sess = sessions.get(code);
    if (!sess) { socket.emit('err', { msg: 'Session not found.' }); return; }

    const cleanName = String(name || '').trim();
    if (!sess.playerNames.includes(cleanName)) {
      socket.emit('err', { msg: `"${cleanName}" is not on the player list.` }); return;
    }
    if (sess.takenNames.has(cleanName)) {
      socket.emit('err', { msg: `"${cleanName}" has already joined.` }); return;
    }

    const startBal = Math.max(1, parseInt(balance) || 500);
    const player = { id: socket.id, name: cleanName, balance: startBal, startingBalance: startBal, casinoGains: 0 };
    sess.players.set(socket.id, player);
    sess.takenNames.add(cleanName);
    socket.join('s:' + code);
    socket.data.code = code;
    socket.data.name = cleanName;

    socket.emit('joined-session', { player, sessionCode: code });
    io.to(sess.admin).emit('player-joined', { player, playerCount: sess.players.size });
    io.to(sess.admin).emit('player-list', { players: [...sess.players.values()] });
  });

  socket.on('play-game', ({ game, bet, params }) => {
    const code = socket.data.code;
    if (!code) { socket.emit('err', { msg: 'Not in a session' }); return; }
    const sess = sessions.get(code);
    const pl   = sess && sess.players.get(socket.id);
    if (!sess || !pl) { socket.emit('err', { msg: 'Session error' }); return; }

    bet = parseInt(bet);
    if (!bet || bet <= 0 || bet > pl.balance) { socket.emit('err', { msg: 'Invalid bet' }); return; }

    let res;
    if      (game === 'coinflip') res = coinFlip(bet, params?.choice);
    else if (game === 'slots')    res = slots(bet);
    else if (game === 'wheel')    res = wheel(bet);
    else { socket.emit('err', { msg: 'Unknown game' }); return; }

    const prev = pl.balance;
    pl.balance = Math.max(0, pl.balance + res.payout);
    const diff = pl.balance - prev;
    pl.casinoGains = (pl.casinoGains || 0) + diff;

    socket.emit('game-result', {
      game, bet, res,
      prevBalance: prev,
      newBalance: pl.balance,
      diff,
      chips: chipsFor(Math.abs(diff)),
      action: diff > 0 ? 'COLLECT' : diff < 0 ? 'RETURN' : 'NONE',
    });
    io.to(sess.admin).emit('player-list', { players: [...sess.players.values()] });

    // Broadcast live leaderboard update to all watchers
    const lbPlayers = [...sess.players.values()]
      .sort((a, b) => (b.casinoGains || 0) - (a.casinoGains || 0));
    io.to('s:' + code).emit('leaderboard-update', { players: lbPlayers, code });
  });

  socket.on('get-leaderboard', ({ code }) => {
    code = String(code || '').toUpperCase().trim();
    const sess = sessions.get(code);
    if (!sess) { socket.emit('err', { msg: 'Session not found' }); return; }
    const players = [...sess.players.values()]
      .sort((a, b) => (b.casinoGains || 0) - (a.casinoGains || 0));
    socket.emit('leaderboard', { players, code });
  });

  // Leaderboard page subscribes to live updates
  socket.on('watch-session', ({ code }) => {
    code = String(code || '').toUpperCase().trim();
    const sess = sessions.get(code);
    if (!sess) { socket.emit('err', { msg: 'Session not found' }); return; }
    socket.join('s:' + code);
    const players = [...sess.players.values()]
      .sort((a, b) => (b.casinoGains || 0) - (a.casinoGains || 0));
    socket.emit('leaderboard', { players, code });
  });

  // Player voluntary logout — frees their name slot
  socket.on('leave-session', ({ code }) => {
    code = String(code || '').toUpperCase().trim();
    const sess = sessions.get(code);
    if (!sess) return;
    const name = socket.data.name;
    sess.players.delete(socket.id);
    if (name) sess.takenNames.delete(name);
    socket.data.name = null;
    socket.leave('s:' + code);
    if (sess.admin !== socket.id) {
      io.to(sess.admin).emit('player-list', { players: [...sess.players.values()] });
    }
    const available = sess.playerNames.filter(n => !sess.takenNames.has(n));
    socket.emit('player-names-list', { code, available });
  });

  socket.on('disconnect', () => {
    const code = socket.data.code;
    if (!code) return;
    const sess = sessions.get(code);
    if (!sess || sess.admin === socket.id) return;
    const name = socket.data.name;
    sess.players.delete(socket.id);
    if (name) sess.takenNames.delete(name);
    io.to(sess.admin).emit('player-list', { players: [...sess.players.values()] });
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log(`🎰  Casino running → http://localhost:${PORT}`));
