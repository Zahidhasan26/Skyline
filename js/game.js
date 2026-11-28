// Game state and rules: level setup, objectives, pickups, combat, scoring.
// The renderer and UI only read from this object and drain `events`.
import * as C from './config.js';
import { City } from './maze.js';
import { Player } from './player.js';
import { Giant } from './giant.js';
import { makeRng } from './rng.js';

export class Game {
  constructor(level = 1, score = 0, seed = Date.now()) {
    this.seed = seed;
    this.totalScore = score;
    this.totalKills = 0;
    this.startLevel(level);
  }

  startLevel(level) {
    this.level = level;
    this.settings = C.difficulty(level);
    this.rng = makeRng((this.seed + level * 7919) >>> 0);
    this.city = new City(C.MAP_SIZE, this.rng);
    this.state = 'playing';          // playing | won | dead | timeup | breached
    this.timeLeft = this.settings.time;
    this.levelKills = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.surgeMeter = 0;
    this.breaches = 0;
    this.canisters = [];
    this.canisterTimer = 2;
    this.spawnTimer = 3;
    this.giants = [];
    this.events = [];
    this.fieldTimer = 0;
    this.elapsed = 0;

    const city = this.city;
    const n = city.size;
    const pickNear = (x, y) => city.nearestStreet(x, y);

    // Player start + objective markers depend on the objective.
    let start;
    this.flare = null;
    this.gate = null;
    if (this.settings.objective === 'extract') {
      start = pickNear(1.5, n - 2.5);
      const field = city.bfs(start.x, start.y);
      let far = start, farD = -1;
      for (const t of city.streetTiles()) {
        const d = field[city.idx(t.x, t.y)];
        if (d !== Infinity && d > farD) { farD = d; far = t; }
      }
      this.flare = { x: far.x + 0.5, y: far.y + 0.5 };
    } else if (this.settings.objective === 'gate') {
      const g = pickNear(n / 2, n - 2.5);
      this.gate = { x: g.x + 0.5, y: g.y + 0.5, tx: g.x, ty: g.y };
      start = pickNear(n / 2, n - 5.5) ?? g;
      this.gateField = city.bfs(g.x, g.y);
    } else {
      start = pickNear(n / 2, n / 2);
    }
    this.player = new Player(city, start.x, start.y, this.settings.gasStart);
    this.playerField = city.bfs(start.x, start.y);

    // Initial giants, spawned away from the player.
    const count = this.settings.objective === 'gate' ? this.settings.giants : this.settings.giants;
    for (let i = 0; i < count; i++) this.spawnGiant(this.settings.objective === 'gate' ? 'gate' : 'patrol');
    this.gateSpawnsLeft = this.settings.objective === 'gate' ? this.settings.giants * 2 + 2 : 0;
  }

  spawnGiant(mode) {
    const city = this.city;
    const tiles = city.streetTiles().filter((t) => {
      const d = this.playerField[city.idx(t.x, t.y)];
      if (d === Infinity || d < 8) return false;
      if (mode === 'gate' && t.y > city.size * 0.4) return false;     // gate attackers start north
      return !this.giants.some((g) => g.alive && Math.hypot(g.x - t.x - 0.5, g.y - t.y - 0.5) < 2.5);
    });
    if (!tiles.length) return;
    const t = this.rng.pick(tiles);
    this.giants.push(new Giant(city, t.x, t.y, this.settings, this.rng, mode));
  }

  get objective() { return this.settings.objective; }
  get aliveGiants() { return this.giants.filter((g) => g.alive).length; }

  // Called by main.js with a ground point (tile units) and an optional giant under the finger.
  tapAt(wx, wy, tappedGiant) {
    if (this.state !== 'playing') return;
    const p = this.player;
    if (tappedGiant && tappedGiant.alive) {
      const reason = p.startGrapple(tappedGiant.x, tappedGiant.y, tappedGiant);
      this.events.push(reason ? { type: 'grappleFail', reason } : { type: 'grapple', attack: true });
      return;
    }
    // Clamp far taps to max range along the same direction.
    let dx = wx - p.x, dy = wy - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist > C.GRAPPLE_RANGE) { dx *= C.GRAPPLE_RANGE / dist; dy *= C.GRAPPLE_RANGE / dist; }
    const s = this.city.nearestStreet(p.x + dx, p.y + dy);
    if (!s) return;
    const reason = p.startGrapple(s.x + 0.5, s.y + 0.5, null);
    this.events.push(reason ? { type: 'grappleFail', reason } : { type: 'grapple' });
  }

  runDir(d) { if (this.state === 'playing') this.player.queueDir(d); }

  update(dt) {
    if (this.state !== 'playing') {
      for (const g of this.giants) if (!g.alive) g.deadTime += dt;
      return;
    }
    this.elapsed += dt;
    const p = this.player;
    const city = this.city;

    // Timer.
    this.timeLeft -= dt;
    if (this.timeLeft <= 0) {
      this.timeLeft = 0;
      if (this.objective === 'gate') return this.win();
      return this.lose('timeup');
    }

    p.update(dt);

    // Re-path 4 times per second.
    this.fieldTimer -= dt;
    if (this.fieldTimer <= 0) {
      this.fieldTimer = 0.25;
      const tx = Math.floor(p.x), ty = Math.floor(p.y);
      if (city.isStreet(tx, ty)) this.playerField = city.bfs(tx, ty);
    }

    for (const g of this.giants) {
      const wasSpotting = g.spotted;
      g.update(dt, p, this.playerField, this.gateField);
      if (g.alive && g.spotted && !wasSpotting) this.events.push({ type: 'spotted', giant: g });
    }
    this.giants = this.giants.filter((g) => g.alive || g.deadTime < 4);

    this.resolveCombat();
    if (this.state !== 'playing') return;

    // Combo window.
    if (this.comboTimer > 0) { this.comboTimer -= dt; if (this.comboTimer <= 0) this.combo = 0; }

    this.updateCanisters(dt);
    this.updateObjective(dt);
  }

  // Angle between a giant's facing and the direction to the attacker, in degrees.
  attackAngle(g, ax, ay) {
    const fx = Math.cos(g.facing), fy = Math.sin(g.facing);
    let vx = ax - g.x, vy = ay - g.y;
    const len = Math.hypot(vx, vy) || 1;
    vx /= len; vy /= len;
    return (Math.acos(Math.max(-1, Math.min(1, fx * vx + fy * vy))) * 180) / Math.PI;
  }

  strike(g, ax, ay) {
    const fromBehind = this.attackAngle(g, ax, ay) > C.BACK_ANGLE;
    if (fromBehind) return this.killGiant(g, 'back');
    if (this.player.shield) {
      this.player.shield = false;
      this.events.push({ type: 'shieldUsed' });
      return this.killGiant(g, 'front');
    }
    this.lose('dead', g);
  }

  resolveCombat() {
    const p = this.player;
    // Grapple landed on a giant: judged by where we launched from.
    if (p.justLanded) {
      const { giant, fromX, fromY } = p.justLanded;
      p.justLanded = null;
      if (giant && giant.alive) { this.strike(giant, fromX, fromY); if (this.state !== 'playing') return; }
    }
    if (p.flying) return;
    for (const g of this.giants) {
      if (!g.alive) continue;
      const dist = Math.hypot(g.x - p.x, g.y - p.y);
      if (dist < C.GIANT_RADIUS + 0.28) {
        this.strike(g, p.x, p.y);
      } else if (g.spotted && dist < C.GRAB_RANGE) {
        if (p.shield) { p.shield = false; this.events.push({ type: 'shieldUsed' }); this.killGiant(g, 'front'); }
        else this.lose('dead', g);
      }
      if (this.state !== 'playing') return;
    }
  }

  killGiant(g, how) {
    g.alive = false;
    g.deadTime = 0;
    this.levelKills++;
    this.totalKills++;
    this.combo = this.comboTimer > 0 ? this.combo + 1 : 1;
    this.comboTimer = C.COMBO_WINDOW;
    const points = C.SCORE_KILL * this.combo;
    this.totalScore += points;
    this.events.push({ type: 'kill', giant: g, how, points, combo: this.combo });
    // Bounce the player a little so they don't stand inside the body.
    const p = this.player;
    if (p.surge <= 0) {
      this.surgeMeter = Math.min(100, this.surgeMeter + C.SURGE_PER_KILL);
      if (this.surgeMeter >= 100) {
        this.surgeMeter = 0;
        p.surge = C.SURGE_DURATION;
        p.shield = true;
        this.events.push({ type: 'surge' });
      }
    }
  }

  updateCanisters(dt) {
    const p = this.player;
    this.canisterTimer -= dt;
    if (this.canisterTimer <= 0 && this.canisters.length < C.GAS_CANISTER_MAX) {
      this.canisterTimer = C.GAS_CANISTER_EVERY;
      const city = this.city;
      const tiles = city.streetTiles().filter((t) => {
        const d = this.playerField[city.idx(t.x, t.y)];
        return d !== Infinity && d >= 3 && d <= 14 &&
          !this.canisters.some((c) => c.tx === t.x && c.ty === t.y);
      });
      if (tiles.length) {
        const t = this.rng.pick(tiles);
        this.canisters.push({ tx: t.x, ty: t.y, x: t.x + 0.5, y: t.y + 0.5, age: 0 });
      }
    }
    for (const c of this.canisters) c.age += dt;
    this.canisters = this.canisters.filter((c) => {
      if (p.z < 0.8 && Math.hypot(c.x - p.x, c.y - p.y) < 0.6) {
        p.gas = Math.min(C.GAS_MAX, p.gas + C.GAS_CANISTER_AMOUNT);
        this.totalScore += C.SCORE_CANISTER;
        this.events.push({ type: 'pickup', x: c.x, y: c.y });
        return false;
      }
      return true;
    });
  }

  updateObjective(dt) {
    const p = this.player;
    if (this.objective === 'extract') {
      if (!p.flying && Math.hypot(this.flare.x - p.x, this.flare.y - p.y) < 0.7) this.win();
    } else if (this.objective === 'purge') {
      if (this.aliveGiants === 0) this.win();
    } else if (this.objective === 'gate') {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.gateSpawnsLeft > 0) {
        this.spawnTimer = this.settings.spawnEvery;
        this.gateSpawnsLeft--;
        this.spawnGiant('gate');
      }
      for (const g of this.giants) {
        if (g.alive && Math.hypot(g.x - this.gate.x, g.y - this.gate.y) < 0.5) {
          g.alive = false;
          g.deadTime = 10;       // vanish, no corpse
          this.breaches++;
          this.events.push({ type: 'breach', count: this.breaches });
          if (this.breaches >= C.GATE_BREACH_LIMIT) return this.lose('breached');
        }
      }
    }
  }

  win() {
    this.state = 'won';
    const bonus = C.SCORE_LEVEL * this.level + Math.floor(this.timeLeft) * C.SCORE_PER_SECOND_LEFT;
    this.levelBonus = bonus;
    this.totalScore += bonus;
    this.events.push({ type: 'won' });
  }

  lose(reason, giant = null) {
    this.state = reason;
    this.player.alive = reason !== 'dead' ? this.player.alive : false;
    this.killer = giant;
    this.events.push({ type: 'lost', reason });
  }
}
