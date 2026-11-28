// DOM side of the game: HUD, screens, popups, leaderboard and the share card.
import { OBJECTIVE_TEXT, GAS_MAX, SURGE_DURATION } from './config.js';

const $ = (id) => document.getElementById(id);
const BOARD_KEY = 'skyline.leaderboard.v1';

export class UI {
  constructor() {
    this.screens = ['menu', 'how', 'settings', 'board', 'intro', 'pause', 'clear', 'over', 'loading'];
    this.backStack = [];
    this.toastTimer = 0;
    document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => this.back()));
  }

  // ---------- screens ----------
  show(name, { remember = true } = {}) {
    const current = this.screens.find((s) => !$(s).classList.contains('hidden'));
    if (remember && current && current !== name) this.backStack.push(current);
    for (const s of this.screens) $(s).classList.toggle('hidden', s !== name);
  }
  hideAll() { for (const s of this.screens) $(s).classList.add('hidden'); this.backStack = []; }
  back() {
    const prev = this.backStack.pop() ?? 'menu';
    this.show(prev, { remember: false });
  }
  setHud(visible) { $('hud').classList.toggle('hidden', !visible); }

  showIntro(game) {
    const o = OBJECTIVE_TEXT[game.objective];
    $('intro-level').textContent = `Level ${game.level}${game.settings.lap ? ` · Lap ${game.settings.lap + 1}` : ''}`;
    $('intro-name').textContent = o.name;
    $('intro-goal').textContent = o.goal;
    this.show('intro', { remember: false });
  }

  // ---------- HUD ----------
  updateHud(game) {
    const p = game.player;
    const o = OBJECTIVE_TEXT[game.objective];
    $('hud-level').textContent = `Level ${game.level} · ${o.name}`;
    let goal = o.goal;
    if (game.objective === 'purge') goal = `Giants left: ${game.aliveGiants}`;
    if (game.objective === 'gate') goal = `Breaches: ${game.breaches} / 3`;
    $('hud-objective').textContent = goal;
    const t = Math.ceil(game.timeLeft);
    const timer = $('hud-timer');
    timer.textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    timer.classList.toggle('low', t <= 15 && game.objective !== 'gate');
    $('hud-score').textContent = game.totalScore.toLocaleString();
    const gasPct = (p.gas / GAS_MAX) * 100;
    $('gas-fill').style.width = `${gasPct}%`;
    $('gas-fill').classList.toggle('low', gasPct < 20);
    const surgeActive = p.surge > 0;
    $('surge-fill').style.width = `${surgeActive ? (p.surge / SURGE_DURATION) * 100 : game.surgeMeter}%`;
    $('surge-label').textContent = surgeActive ? (p.shield ? 'Surge + shield' : 'Surge') : 'Surge';
    $('surge-label').classList.toggle('active', surgeActive);
  }

  // Arrow at the screen edge pointing to the objective when it's off-screen.
  updateArrow(target, renderer, kind) {
    const el = $('objective-arrow');
    if (!target) { el.classList.add('hidden'); return; }
    const s = renderer.project(target.x, target.y, 0.5);
    const w = window.innerWidth, h = window.innerHeight, m = 40;
    const onScreen = !s.behind && s.x > m && s.x < w - m && s.y > m + 40 && s.y < h - m - 40;
    el.classList.toggle('hidden', onScreen);
    el.classList.toggle('gate', kind === 'gate');
    if (onScreen) return;
    const cx = w / 2, cy = h / 2;
    let dx = s.x - cx, dy = s.y - cy;
    if (s.behind) { dx = -dx; dy = -dy; }
    const scale = Math.min((w / 2 - m) / Math.abs(dx || 1), (h / 2 - m - 50) / Math.abs(dy || 1));
    el.style.left = `${cx + dx * scale - 11}px`;
    el.style.top = `${cy + dy * scale - 11}px`;
    el.style.transform = `rotate(${Math.atan2(dy, dx) + Math.PI / 2}rad)`;
  }

  popup(x, y, text) {
    const el = document.createElement('div');
    el.className = 'popup';
    el.textContent = text;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    $('popups').appendChild(el);
    setTimeout(() => el.remove(), 1000);
  }

  toast(text, kind = '', ms = 1200) {
    const el = $('toast');
    el.textContent = text;
    el.className = `toast show ${kind}`;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { el.className = 'toast'; }, ms);
  }

  // ---------- end screens ----------
  statHtml(pairs) {
    return pairs.map(([k, v]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('');
  }

  showClear(game) {
    const titles = { extract: 'Extraction complete', purge: 'District purged', gate: 'The gate holds' };
    $('clear-title').textContent = titles[game.objective];
    $('clear-stats').innerHTML = this.statHtml([
      ['Kills', game.levelKills],
      ['Time left', `${Math.floor(game.timeLeft)}s`],
      ['Level bonus', `+${game.levelBonus}`],
      ['Score', game.totalScore.toLocaleString()],
    ]);
    this.show('clear', { remember: false });
  }

  showGameOver(game) {
    const reasons = { dead: 'You were caught', timeup: 'Out of time', breached: 'The gate fell' };
    $('over-reason').textContent = reasons[game.state] ?? 'Run over';
    $('over-score').textContent = game.totalScore.toLocaleString();
    $('over-stats').innerHTML = this.statHtml([
      ['Level', game.level],
      ['Giants down', game.totalKills],
    ]);
    $('name-entry').classList.toggle('hidden', game.totalScore <= 0);
    $('name-input').value = localStorage.getItem('skyline.name') ?? '';
    $('save-score-btn').disabled = false;
    $('save-score-btn').textContent = 'Save';
    this.show('over', { remember: false });
  }

  // ---------- leaderboard ----------
  loadBoard() {
    try { return JSON.parse(localStorage.getItem(BOARD_KEY)) ?? []; } catch { return []; }
  }

  saveScore(entry) {
    const board = this.loadBoard();
    board.push(entry);
    board.sort((a, b) => b.score - a.score);
    const top = board.slice(0, 10);
    try { localStorage.setItem(BOARD_KEY, JSON.stringify(top)); } catch { /* storage full or blocked */ }
    return top;
  }

  renderBoard(highlightDate) {
    const list = $('board-list');
    const board = this.loadBoard();
    if (!board.length) { list.innerHTML = '<li class="empty">No scores yet. Go set one.</li>'; return; }
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    list.innerHTML = board.map((e) => `
      <li class="${e.date === highlightDate ? 'me' : ''}">
        <span>${esc(e.name)}<span class="m">Level ${e.level} · ${e.kills} giants</span></span>
        <span class="s">${e.score.toLocaleString()}</span>
      </li>`).join('');
  }

  // ---------- share card ----------
  async makeScoreCard(game, snapshot) {
    const W = 1080, H = 1350;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    // Background: the actual last frame of the run, or a gradient.
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#3a2148'); grad.addColorStop(1, '#140a1c');
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    if (snapshot) {
      const img = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = snapshot; });
      if (img) {
        const s = Math.max(W / img.width, H / img.height);
        g.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s);
      }
    }
    const shade = g.createLinearGradient(0, 0, 0, H);
    shade.addColorStop(0, 'rgba(20,10,28,0.55)'); shade.addColorStop(0.45, 'rgba(20,10,28,0.15)'); shade.addColorStop(1, 'rgba(20,10,28,0.92)');
    g.fillStyle = shade; g.fillRect(0, 0, W, H);

    await document.fonts?.ready;
    g.textAlign = 'center';
    const title = g.createLinearGradient(0, 80, 0, 220);
    title.addColorStop(0, '#ffe2c4'); title.addColorStop(1, '#ff8a52');
    g.fillStyle = title;
    g.font = '700 150px "Chakra Petch", sans-serif';
    g.fillText('SKYLINE', W / 2, 220);

    g.fillStyle = '#c4a9b8';
    g.font = '500 34px "Chakra Petch", sans-serif';
    g.fillText('FINAL SCORE', W / 2, 960);
    g.fillStyle = '#ffffff';
    g.font = '700 150px "Chakra Petch", sans-serif';
    g.fillText(game.totalScore.toLocaleString(), W / 2, 1100);

    g.font = '600 40px Inter, sans-serif';
    g.fillStyle = '#ffb47a';
    g.fillText(`Level ${game.level}   ·   ${game.totalKills} giants down`, W / 2, 1180);
    g.fillStyle = '#c4a9b8';
    g.font = '400 30px Inter, sans-serif';
    g.fillText(`Can you beat it?  ${location.host}${location.pathname}`, W / 2, 1270);
    return c;
  }

  async shareCard(canvas) {
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
    const file = new File([blob], 'skyline-score.png', { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Skyline', text: 'My Skyline run' }); return; } catch { /* cancelled */ }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'skyline-score.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
}
