// Striker Sunday — a complete 5-a-side soccer game.
// Canvas 2D, no network, no external assets. Keyboard + mouse.
// Deterministic: ?seed=N picks the RNG; ?shot=start|play|end renders a
// fixed match state for screenshots (start=kickoff, play=mid-match,
// end=full-time). Node 22 runs the same logic headlessly via tools-sim.
//
// Controls: WASD / arrows move the highlighted blue player (auto-switches
// to the blue player nearest the ball). Space shoots at the red goal,
// X or mouse click passes toward the click / nearest teammate.
// R restarts the match. Match length 3:00; the team ahead at 0:00 wins.

'use strict';

const W = 960, H = 600;
const PITCH = { x: 40, y: 60, w: 880, h: 480 }; // inner pitch bounds
const GOAL_H = 150;                            // goal mouth height
const MATCH_LEN = 180;                         // seconds
const params = new URLSearchParams(location.search);
const SEED = Number(params.get('seed') || '1') >>> 0;
const SHOT = params.get('shot') || '';

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(SEED);
function rand(a, b) { return a + rng() * (b - a); }

// ---- audio (WebAudio beeps, generated locally; silent until a gesture) ----
let AC = null;
function beep(freq, dur, type, vol) {
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    if (AC.state === 'suspended') AC.resume();
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(vol || 0.08, AC.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur);
    o.connect(g).connect(AC.destination);
    o.start(); o.stop(AC.currentTime + dur);
  } catch (e) { /* audio unavailable: play silent */ }
}
const sfx = {
  kick() { beep(180, 0.08, 'triangle', 0.12); },
  goal() { beep(523, 0.15, 'square', 0.08); setTimeout(() => beep(659, 0.15, 'square', 0.08), 120); setTimeout(() => beep(784, 0.3, 'square', 0.08), 240); },
  whistle() { beep(2200, 0.25, 'square', 0.05); setTimeout(() => beep(2200, 0.25, 'square', 0.05), 300); },
};

// ---- teams ----
const FORM = [ // [x fraction of half, y fraction] from own goal
  { role: 'GK', x: 0.04, y: 0.50 },
  { role: 'DF', x: 0.22, y: 0.28 },
  { role: 'DF', x: 0.22, y: 0.72 },
  { role: 'MF', x: 0.48, y: 0.35 },
  { role: 'FW', x: 0.48, y: 0.65 },
];
function makeTeam(color, dark, attacksRight) {
  return FORM.map((f, i) => ({
    id: i, role: f.role, color, dark, attacksRight,
    hx: f.x, hy: f.y, // home position fractions
    x: 0, y: 0, vx: 0, vy: 0, r: 13, speed: f.role === 'GK' ? 2.1 : 2.6,
    hasBall: false, kickCd: 0,
  }));
}

const state = {
  blue: makeTeam('#2563eb', '#1e40af', true),
  red: makeTeam('#dc2626', '#991b1b', false),
  ball: { x: W / 2, y: H / 2, vx: 0, vy: 0, r: 8 },
  scoreB: 0, scoreR: 0,
  clock: MATCH_LEN, // seconds remaining
  phase: 'kickoff', // kickoff | play | goal | fulltime
  phaseT: 0,
  message: 'KICK OFF',
  controlled: 4, // blue index under player control
  lastTouch: null,
};

function placeKickoff() {
  const place = (team, flip) => {
    team.forEach((p) => {
      const fx = flip ? 1 - p.hx : p.hx;
      p.x = PITCH.x + fx * PITCH.w;
      p.y = PITCH.y + p.hy * PITCH.h;
      p.vx = 0; p.vy = 0; p.hasBall = false; p.kickCd = 0;
    });
  };
  place(state.blue, false);
  place(state.red, true);
  state.ball.x = W / 2; state.ball.y = H / 2;
  state.ball.vx = 0; state.ball.vy = 0;
  state.controlled = 4;
}

function goalMouthY() { return { top: H / 2 - GOAL_H / 2, bot: H / 2 + GOAL_H / 2 }; }

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

function nearestToBall(team) {
  let best = team[0], bd = 1e9;
  for (const p of team) { const d = dist(p, state.ball); if (d < bd) { bd = d; best = p; } }
  return best;
}

function moveToward(p, tx, ty, speed) {
  const d = Math.hypot(tx - p.x, ty - p.y);
  if (d < 1) return;
  const s = Math.min(speed, d);
  p.vx = ((tx - p.x) / d) * s;
  p.vy = ((ty - p.y) / d) * s;
  p.x += p.vx; p.y += p.vy;
}

function kickBall(p, tx, ty, power) {
  const d = Math.hypot(tx - p.x, ty - p.y) || 1;
  state.ball.vx = ((tx - p.x) / d) * power;
  state.ball.vy = ((ty - p.y) / d) * power;
  state.ball.x = p.x + ((tx - p.x) / d) * (p.r + state.ball.r + 1);
  state.ball.y = p.y + ((ty - p.y) / d) * (p.r + state.ball.r + 1);
  p.kickCd = 20;
  state.lastTouch = p;
  sfx.kick();
}

function playerShoot(p) {
  const goalY = H / 2 + rand(-40, 40);
  const tx = p.attacksRight ? W - 10 : 10;
  kickBall(p, tx, goalY, 9);
}

function playerPass(p, team) {
  // pass to the teammate furthest upfield who is not the passer
  let best = null, bestScore = -1e9;
  for (const q of team) {
    if (q === p) continue;
    const up = p.attacksRight ? q.x - p.x : p.x - q.x;
    const score = up - dist(p, q) * 0.3;
    if (score > bestScore) { bestScore = score; best = q; }
  }
  if (best) kickBall(p, best.x, best.y, 6.5);
}

function aiAct(p, team, opp) {
  const b = state.ball;
  const dBall = dist(p, b);
  const goalX = p.attacksRight ? W - 8 : 8;
  const ownGoalX = p.attacksRight ? 8 : W - 8;
  if (p.role === 'GK') {
    // track the ball vertically, stay near the goal line
    const tx = ownGoalX + (p.attacksRight ? 26 : -26);
    const ty = clamp(b.y, H / 2 - 90, H / 2 + 90);
    moveToward(p, tx, ty, p.speed);
    if (dBall < p.r + b.r + 2 && p.kickCd <= 0) {
      // clear it upfield
      kickBall(p, p.attacksRight ? W * 0.7 : W * 0.3, rand(H * 0.25, H * 0.75), 7);
    }
    return;
  }
  const chaser = nearestToBall(team) === p;
  if (chaser && dBall < 260) {
    moveToward(p, b.x, b.y, p.speed);
    if (dBall < p.r + b.r + 2 && p.kickCd <= 0) {
      const dGoal = Math.hypot(goalX - p.x, H / 2 - p.y);
      if (dGoal < 260) playerShoot(p);
      else {
        // dribble upfield
        const tx = p.attacksRight ? p.x + 120 : p.x - 120;
        kickBall(p, tx, clamp(p.y + rand(-40, 40), PITCH.y + 20, PITCH.y + PITCH.h - 20), 3.5);
      }
    }
  } else {
    // hold a shifted home position, leaning toward the ball
    const fx = p.attacksRight ? p.hx : 1 - p.hx;
    const hx = PITCH.x + fx * PITCH.w + (b.x - W / 2) * 0.12;
    const hy = PITCH.y + p.hy * PITCH.h + (b.y - H / 2) * 0.12;
    moveToward(p, clamp(hx, PITCH.x + 15, PITCH.x + PITCH.w - 15), clamp(hy, PITCH.y + 15, PITCH.y + PITCH.h - 15), p.speed * 0.8);
  }
}

// ---- input ----
const keys = {};
let mouse = null;
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys[e.key.toLowerCase()] = true;
  if (e.key.toLowerCase() === 'r') restart();
  if (e.key === ' ' && state.phase === 'play') {
    const p = state.blue[state.controlled];
    if (dist(p, state.ball) < p.r + state.ball.r + 4 && p.kickCd <= 0) playerShoot(p);
  }
  if (e.key.toLowerCase() === 'x' && state.phase === 'play') {
    const p = state.blue[state.controlled];
    if (dist(p, state.ball) < p.r + state.ball.r + 4 && p.kickCd <= 0) playerPass(p, state.blue);
  }
});
addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
const canvas = document.getElementById('game');
canvas.addEventListener('mousedown', (e) => {
  const r = canvas.getBoundingClientRect();
  mouse = { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
  if (state.phase === 'play') {
    const p = state.blue[state.controlled];
    if (dist(p, state.ball) < p.r + state.ball.r + 4 && p.kickCd <= 0) kickBall(p, mouse.x, mouse.y, 6.5);
  }
});

function restart() {
  state.scoreB = 0; state.scoreR = 0; state.clock = MATCH_LEN;
  state.phase = 'kickoff'; state.phaseT = 0; state.message = 'KICK OFF';
  placeKickoff();
}

function doGoal(scoredByBlue) {
  if (scoredByBlue) state.scoreB++; else state.scoreR++;
  state.phase = 'goal'; state.phaseT = 0;
  state.message = scoredByBlue ? 'GOAL! BLUE SCORES' : 'GOAL! RED SCORES';
  sfx.goal(); sfx.whistle();
}

function update() {
  if (state.phase === 'fulltime') return;
  state.phaseT++;
  if (state.phase === 'kickoff' && state.phaseT > 70) {
    state.phase = 'play'; state.message = '';
  }
  if (state.phase === 'goal' && state.phaseT > 110) {
    placeKickoff(); state.phase = 'kickoff'; state.phaseT = 0; state.message = 'KICK OFF';
  }
  if (state.phase !== 'play') return;

  // clock
  state.clock -= 1 / 60;
  if (state.clock <= 0) {
    state.clock = 0; state.phase = 'fulltime'; state.phaseT = 0;
    state.message = state.scoreB === state.scoreR ? 'FULL TIME — DRAW'
      : state.scoreB > state.scoreR ? 'FULL TIME — BLUE WINS!' : 'FULL TIME — RED WINS!';
    sfx.whistle();
    return;
  }

  // player control: switch to the blue player nearest the ball
  // (AUTO_ALL: preset simulation drives every player with AI)
  const near = nearestToBall(state.blue);
  if (!AUTO_ALL && dist(near, state.ball) < 200) state.controlled = near.id;
  const p = state.blue[state.controlled];
  let mx = 0, my = 0;
  if (!AUTO_ALL) {
    if (keys['arrowleft'] || keys['a']) mx -= 1;
    if (keys['arrowright'] || keys['d']) mx += 1;
    if (keys['arrowup'] || keys['w']) my -= 1;
    if (keys['arrowdown'] || keys['s']) my += 1;
  }
  if (mx || my) {
    const d = Math.hypot(mx, my);
    p.x += (mx / d) * p.speed * 1.25;
    p.y += (my / d) * p.speed * 1.25;
  }
  // dribble: ball sticks lightly to the controlled player
  if (dist(p, state.ball) < p.r + state.ball.r + 2 && p.kickCd <= 0 && (mx || my)) {
    state.ball.vx = (mx / (Math.hypot(mx, my) || 1)) * 2.2;
    state.ball.vy = (my / (Math.hypot(mx, my) || 1)) * 2.2;
  }

  // AI for everyone else (or everyone, in preset simulation)
  for (const q of state.blue) if (AUTO_ALL || q !== p) aiAct(q, state.blue, state.red);
  for (const q of state.red) aiAct(q, state.red, state.blue);

  // keep players on the pitch
  for (const q of [...state.blue, ...state.red]) {
    q.x = clamp(q.x, PITCH.x + 8, PITCH.x + PITCH.w - 8);
    q.y = clamp(q.y, PITCH.y + 8, PITCH.y + PITCH.h - 8);
    if (q.kickCd > 0) q.kickCd--;
  }

  // ball physics
  const b = state.ball;
  b.x += b.vx; b.y += b.vy;
  b.vx *= 0.985; b.vy *= 0.985;
  if (Math.hypot(b.vx, b.vy) < 0.05) { b.vx = 0; b.vy = 0; }
  const gm = goalMouthY();
  // goals: ball crosses the line inside the mouth
  if (b.x - b.r <= PITCH.x && b.y > gm.top && b.y < gm.bot) { doGoal(false); return; }
  if (b.x + b.r >= PITCH.x + PITCH.w && b.y > gm.top && b.y < gm.bot) { doGoal(true); return; }
  // walls bounce elsewhere
  if (b.x - b.r < PITCH.x) { b.x = PITCH.x + b.r; b.vx = Math.abs(b.vx) * 0.8; }
  if (b.x + b.r > PITCH.x + PITCH.w) { b.x = PITCH.x + PITCH.w - b.r; b.vx = -Math.abs(b.vx) * 0.8; }
  if (b.y - b.r < PITCH.y) { b.y = PITCH.y + b.r; b.vy = Math.abs(b.vy) * 0.8; }
  if (b.y + b.r > PITCH.y + PITCH.h) { b.y = PITCH.y + PITCH.h - b.r; b.vy = -Math.abs(b.vy) * 0.8; }
  // player-ball contact: push the ball
  for (const q of [...state.blue, ...state.red]) {
    const d = dist(q, b);
    if (d < q.r + b.r && d > 0) {
      const nx = (b.x - q.x) / d, ny = (b.y - q.y) / d;
      b.x = q.x + nx * (q.r + b.r);
      b.y = q.y + ny * (q.r + b.r);
      const push = 2.0;
      b.vx += nx * push; b.vy += ny * push;
    }
  }
}

// ---- render ----
const ctx = canvas.getContext('2d');
function fmtClock(s) {
  const m = Math.floor(s / 60), ss = Math.floor(s % 60);
  return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}
function draw() {
  ctx.clearRect(0, 0, W, H);
  // scoreboard
  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, W, 48);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(`BLUE  ${state.scoreB}  —  ${state.scoreR}  RED`, W / 2 - 90, 25);
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillStyle = '#fbbf24';
  ctx.fillText(fmtClock(state.clock), W / 2 + 190, 25);
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillStyle = '#cfe8d4';
  ctx.textAlign = 'left';
  ctx.fillText('STRIKER SUNDAY · 5-A-SIDE', 16, 25);
  ctx.textAlign = 'right';
  ctx.fillText(state.phase === 'fulltime' ? 'FULL TIME' : '3:00 MATCH', W - 16, 25);

  // pitch
  const px = PITCH.x, py = PITCH.y, pw = PITCH.w, ph = PITCH.h;
  ctx.fillStyle = '#2e8b47';
  ctx.fillRect(px, py, pw, ph);
  for (let i = 0; i < 8; i++) {
    if (i % 2 === 0) { ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fillRect(px + (i * pw) / 8, py, pw / 8, ph); }
  }
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
  ctx.strokeRect(px, py, pw, ph);
  ctx.beginPath(); ctx.moveTo(W / 2, py); ctx.lineTo(W / 2, py + ph); ctx.stroke();
  ctx.beginPath(); ctx.arc(W / 2, H / 2, 70, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(W / 2, H / 2, 4, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  // penalty boxes
  ctx.strokeRect(px, H / 2 - 110, 110, 220);
  ctx.strokeRect(px + pw - 110, H / 2 - 110, 110, 220);
  ctx.strokeRect(px, H / 2 - 60, 45, 120);
  ctx.strokeRect(px + pw - 45, H / 2 - 60, 45, 120);
  // goals
  const gm = goalMouthY();
  ctx.fillStyle = '#fff';
  ctx.fillRect(px - 14, gm.top, 14, GOAL_H);
  ctx.fillRect(px + pw, gm.top, 14, GOAL_H);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.strokeRect(px - 14, gm.top, 14, GOAL_H);
  ctx.strokeRect(px + pw, gm.top, 14, GOAL_H);

  // players
  const drawPlayer = (pl, isControlled) => {
    ctx.beginPath(); ctx.arc(pl.x, pl.y, pl.r, 0, Math.PI * 2);
    ctx.fillStyle = pl.color; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = pl.dark; ctx.stroke();
    if (isControlled) {
      ctx.beginPath(); ctx.arc(pl.x, pl.y, pl.r + 5, 0, Math.PI * 2);
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3; ctx.stroke();
    }
    ctx.fillStyle = '#fff'; ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(pl.role, pl.x, pl.y);
  };
  for (const pl of state.red) drawPlayer(pl, false);
  for (const pl of state.blue) drawPlayer(pl, pl.id === state.controlled);

  // ball with shadow
  ctx.beginPath(); ctx.ellipse(state.ball.x, state.ball.y + 6, 9, 4, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fill();
  ctx.beginPath(); ctx.arc(state.ball.x, state.ball.y, state.ball.r, 0, Math.PI * 2);
  ctx.fillStyle = '#fff'; ctx.fill();
  ctx.lineWidth = 1.5; ctx.strokeStyle = '#111'; ctx.stroke();
  ctx.beginPath(); ctx.arc(state.ball.x, state.ball.y, 3, 0, Math.PI * 2);
  ctx.fillStyle = '#111'; ctx.fill();

  // banner message
  if (state.message) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(W / 2 - 260, H / 2 - 44, 520, 88);
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 40px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(state.message, W / 2, H / 2 - 8);
    if (state.phase === 'fulltime') {
      ctx.fillStyle = '#fff'; ctx.font = '18px system-ui, sans-serif';
      ctx.fillText('Press R to play again', W / 2, H / 2 + 26);
    }
  }
}

function loop() {
  update();
  draw();
  requestAnimationFrame(loop);
}

// ---- deterministic shot presets (for screenshots) ----
let AUTO_ALL = false;
function simulate(ticks) {
  AUTO_ALL = true;
  for (let i = 0; i < ticks; i++) update();
  AUTO_ALL = false;
}

placeKickoff();
if (SHOT === 'play') {
  // 75 seconds of AI-vs-AI, then a live mid-match frame
  state.phase = 'play'; state.phaseT = 0; state.message = '';
  state.clock = MATCH_LEN - 75;
  state.scoreB = 1; state.scoreR = 0; // a goal happened on the way
  simulate(75 * 60);
  // nudge the ball into open play for a lively frame
  state.ball.x = W / 2 + 60; state.ball.y = H / 2 - 40;
  state.ball.vx = 1.5; state.ball.vy = 0.8;
} else if (SHOT === 'end') {
  state.phase = 'play'; state.phaseT = 0; state.message = '';
  state.clock = 2; state.scoreB = 2; state.scoreR = 1;
  simulate(120); // two seconds to the whistle
  state.clock = 0; state.phase = 'fulltime'; state.phaseT = 0;
  state.message = 'FULL TIME — BLUE WINS!';
}
draw();
requestAnimationFrame(loop);
