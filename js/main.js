// Entry point: wires input, game logic, renderer, UI and audio into one loop.
import { Game } from './game.js';
import { Renderer } from './render.js';
import { Input } from './input.js';
import { Tilt } from './tilt.js';
import { UI } from './ui.js';
import { Audio } from './audio.js';

const $ = (id) => document.getElementById(id);
const STEP = 1 / 60;

// ---------- settings ----------
const SETTINGS_KEY = 'skyline.settings.v1';
const settings = Object.assign(
  { sound: true, tilt: true, quality: matchMedia('(pointer: coarse)').matches && window.devicePixelRatio > 2.5 ? 'low' : 'high' },
  (() => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) ?? {}; } catch { return {}; } })(),
);
const saveSettings = () => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* ignore */ } };

// ---------- systems ----------
const canvas = $('game');
const input = new Input(canvas);
const tilt = new Tilt(input);
const ui = new UI();
const audio = new Audio();
let renderer;
try {
  renderer = new Renderer(canvas, settings.quality);
} catch (err) {
  $('loading').innerHTML = '<div class="panel"><h2>WebGL unavailable</h2><p>Skyline needs a browser with WebGL. Try Chrome or Safari.</p></div>';
  throw err;
}
audio.setMuted(!settings.sound);
tilt.enabled = settings.tilt;

// ---------- state ----------
let game = null;
let mode = 'menu';        // menu | intro | playing | paused | ending
let timeScale = 1;
let endTimer = 0;
let snapshot = null;
let wantSnapshot = false;
let savedEntryDate = null;

// Menu backdrop: a live city with patrolling giants and a slow camera drift.
function startDemo() {
  game = new Game(2, 0, (Math.random() * 1e9) | 0);
  game.player.alive = false;
  renderer.buildLevel(game);
  mode = 'menu';
}

function startRun() {
  audio.unlock();
  if (settings.tilt) tilt.requestPermission().then(() => tilt.recenter());
  game = new Game(1, 0, (Math.random() * 1e9) | 0);
  savedEntryDate = null;
  beginLevel();
}

function beginLevel() {
  renderer.buildLevel(game);
  input.clear();
  timeScale = 1;
  mode = 'intro';
  ui.setHud(false);
  ui.showIntro(game);
}

function go() {
  audio.play('click');
  ui.hideAll();
  ui.setHud(true);
  input.enabled = true;
  input.clear();
  mode = 'playing';
}

function pause() {
  if (mode !== 'playing') return;
  mode = 'paused';
  input.enabled = false;
  ui.show('pause', { remember: false });
}

function resume() {
  ui.hideAll();
  input.enabled = true;
  input.clear();
  mode = 'playing';
}

function toMenu() {
  ui.setHud(false);
  input.enabled = false;
  startDemo();
  ui.hideAll();
  ui.show('menu', { remember: false });
}

// ---------- events from the game ----------
function handleEvents() {
  for (const e of game.events) {
    renderer.handleEvent(e, game);
    switch (e.type) {
      case 'grapple': audio.play('grapple'); {
        const f = game.player.flight;
        if (f) renderer.showMarker(f.tx, f.ty, true);
      } break;
      case 'grappleFail':
        audio.play('fail');
        if (e.reason === 'noGas') ui.toast('Out of gas', 'danger', 900);
        else if (e.reason === 'tooFar') ui.toast('Too far', '', 700);
        break;
      case 'kill': {
        audio.play('kill');
        const s = renderer.project(e.giant.x, e.giant.y, 1.6);
        ui.popup(s.x, s.y, e.combo > 1 ? `+${e.points}  x${e.combo}` : `+${e.points}`);
        if (e.how === 'front') ui.toast('Shield strike', 'surge', 900);
        break;
      }
      case 'spotted': audio.play('spotted'); break;
      case 'pickup': {
        audio.play('pickup');
        const s = renderer.project(e.x, e.y, 0.5);
        ui.popup(s.x, s.y, '+Gas');
        break;
      }
      case 'surge': audio.play('surge'); ui.toast('SURGE', 'surge', 1300); break;
      case 'shieldUsed': audio.play('surge'); break;
      case 'breach': audio.play('breach'); ui.toast(`Gate breached ${e.count}/3`, 'danger', 1100); break;
      case 'won':
        audio.play('win');
        ui.toast('Level clear', 'surge', 1200);
        mode = 'ending'; endTimer = 1.3; input.enabled = false;
        break;
      case 'lost':
        if (e.reason === 'dead') { audio.play('death'); timeScale = 0.25; ui.toast('Caught', 'danger', 1500); }
        else { audio.play('breach'); ui.toast(e.reason === 'timeup' ? 'Out of time' : 'The gate fell', 'danger', 1500); }
        mode = 'ending'; endTimer = 1.6; input.enabled = false; wantSnapshot = true;
        break;
    }
  }
  game.events.length = 0;
}

// ---------- main loop ----------
let last = performance.now();
let acc = 0;
let demoAngle = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const real = Math.min(0.1, (now - last) / 1000);
  last = now;
  tilt.update(real);

  if (mode === 'menu') {
    // Drift the invisible camera target around the city.
    demoAngle += real * 0.08;
    const c = game.city.size / 2;
    game.player.x = c + Math.cos(demoAngle) * 6;
    game.player.y = c + Math.sin(demoAngle * 1.3) * 6;
    for (const g of game.giants) g.update(real, game.player, game.playerField, game.gateField);
  }

  if (mode === 'playing' || mode === 'ending') {
    for (const d of input.dirQueue) game.runDir(d);
    input.dirQueue.length = 0;
    for (const t of input.taps) {
      const w = renderer.screenToWorld(t.x, t.y, game);
      game.tapAt(w.x, w.y, w.giant);
      const last = game.events[game.events.length - 1];
      if (last?.type === 'grappleFail') renderer.showMarker(w.x, w.y, false);
    }
    input.taps.length = 0;

    acc += real * timeScale;
    while (acc >= STEP) { game.update(STEP); acc -= STEP; }
    handleEvents();

    if (mode === 'ending') {
      endTimer -= real;
      if (endTimer <= 0) {
        timeScale = 1;
        if (game.state === 'won') { mode = 'intro'; ui.setHud(false); ui.showClear(game); }
        else { mode = 'over'; ui.setHud(false); ui.showGameOver(game); }
      }
    }
  }

  renderer.render(game, mode === 'paused' || mode === 'intro' || mode === 'over' ? 0 : real * timeScale, tilt);
  if (wantSnapshot && endTimer < 0.6) {
    // Capture the scene right after rendering (before the browser clears the buffer).
    try { snapshot = canvas.toDataURL('image/jpeg', 0.85); } catch { snapshot = null; }
    wantSnapshot = false;
  }

  if (mode === 'playing' || mode === 'ending') {
    ui.updateHud(game);
    let target = game.flare ?? game.gate;
    if (game.objective === 'purge') {
      let best = null, bd = Infinity;
      for (const g of game.giants) {
        if (!g.alive) continue;
        const d = Math.hypot(g.x - game.player.x, g.y - game.player.y);
        if (d < bd) { bd = d; best = g; }
      }
      target = best;
    }
    ui.updateArrow(mode === 'playing' ? target : null, renderer, game.objective);
  } else {
    ui.updateArrow(null, renderer);
  }
}

// ---------- buttons ----------
const click = (id, fn) => $(id).addEventListener('click', () => { audio.unlock(); audio.play('click'); fn(); });
click('play-btn', startRun);
click('how-btn', () => ui.show('how'));
click('board-btn', () => { ui.renderBoard(); ui.show('board'); });
click('settings-btn', () => ui.show('settings'));
click('intro-go', go);
click('pause-btn', pause);
click('resume-btn', resume);
click('pause-settings-btn', () => ui.show('settings'));
click('quit-btn', toMenu);
click('next-btn', () => { game.startLevel(game.level + 1); beginLevel(); });
click('retry-btn', startRun);
click('over-menu-btn', toMenu);
click('recenter-btn', () => tilt.recenter());
click('save-score-btn', () => {
  const name = ($('name-input').value.trim() || 'Player').slice(0, 14);
  try { localStorage.setItem('skyline.name', name); } catch { /* ignore */ }
  savedEntryDate = Date.now();
  ui.saveScore({ name, score: game.totalScore, level: game.level, kills: game.totalKills, date: savedEntryDate });
  $('save-score-btn').textContent = 'Saved';
  $('save-score-btn').disabled = true;
  ui.renderBoard(savedEntryDate);
  ui.show('board');
});
click('share-btn', async () => {
  const card = await ui.makeScoreCard(game, snapshot);
  await ui.shareCard(card);
});
input.onPause = () => (mode === 'playing' ? pause() : mode === 'paused' ? resume() : null);

// Settings toggles
$('set-sound').checked = settings.sound;
$('set-tilt').checked = settings.tilt;
$('set-quality').checked = settings.quality === 'high';
$('set-sound').addEventListener('change', (e) => { settings.sound = e.target.checked; audio.setMuted(!settings.sound); saveSettings(); });
$('set-tilt').addEventListener('change', async (e) => {
  settings.tilt = e.target.checked;
  tilt.enabled = settings.tilt;
  if (settings.tilt) await tilt.requestPermission();
  saveSettings();
});
$('set-quality').addEventListener('change', (e) => { settings.quality = e.target.checked ? 'high' : 'low'; renderer.setQuality(settings.quality); saveSettings(); });

window.addEventListener('resize', () => renderer.resize());
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// ---------- boot ----------
startDemo();
ui.show('menu', { remember: false });
requestAnimationFrame(frame);

// Exposed for automated tests and debugging in the console.
window.__skyline = { get game() { return game; }, get snapshot() { return snapshot; }, renderer, input, ui, startRun, go };
