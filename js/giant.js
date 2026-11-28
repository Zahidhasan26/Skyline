// Giant AI. Giants move along streets like Pac-Man ghosts.
//   patrol: wander, never U-turn unless stuck
//   chase:  follow the player's BFS distance field
//   gate:   march toward the gate, break off to chase if they spot the player
import { DIRS } from './maze.js';
import { LOSE_SIGHT_TIME } from './config.js';

let nextId = 1;

export class Giant {
  constructor(city, tx, ty, settings, rng, mode = 'patrol') {
    this.id = nextId++;
    this.city = city;
    this.rng = rng;
    this.x = tx + 0.5;
    this.y = ty + 0.5;
    this.dir = rng.int(0, 3);
    this.facing = Math.atan2(DIRS[this.dir].y, DIRS[this.dir].x); // smoothed angle
    this.baseMode = mode;
    this.mode = mode;
    this.alive = true;
    this.deadTime = 0;
    this.alertTime = 0;     // seconds since last seen the player while chasing
    this.spotted = false;   // can see the player right now
    this.settings = settings;
    this.scale = 0.92 + rng.next() * 0.25;
    this.walkPhase = rng.next() * 10;
    this.reachedGate = false;
  }

  get speed() {
    return this.mode === 'chase' ? this.settings.giantChaseSpeed : this.settings.giantPatrolSpeed;
  }

  // Is the point inside this giant's vision cone (and not behind a building)?
  canSee(px, py) {
    const dx = px - this.x, dy = py - this.y;
    const dist = Math.hypot(dx, dy);
    if (dist > this.settings.coneRange || dist < 0.01) return dist < 0.01;
    const ang = Math.atan2(dy, dx);
    let diff = Math.abs(ang - this.facing) % (Math.PI * 2);
    if (diff > Math.PI) diff = Math.PI * 2 - diff;
    if (diff > (this.settings.coneHalfAngle * Math.PI) / 180) return false;
    return this.city.lineOfSight(this.x, this.y, px, py);
  }

  update(dt, player, playerField, gateField) {
    if (!this.alive) { this.deadTime += dt; return; }
    this.walkPhase += dt * this.speed * 2.2;

    // Perception (airborne players are hard to track).
    this.spotted = player.alive && !player.flying && this.canSee(player.x, player.y);
    if (this.spotted) { this.mode = 'chase'; this.alertTime = 0; }
    else if (this.mode === 'chase') {
      this.alertTime += dt;
      if (this.alertTime > LOSE_SIGHT_TIME) this.mode = this.baseMode;
    }

    this.move(dt, playerField, gateField);

    // Smoothly turn the body toward the travel direction.
    const target = Math.atan2(DIRS[this.dir].y, DIRS[this.dir].x);
    let diff = target - this.facing;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.facing += diff * Math.min(1, dt * 9);
  }

  move(dt, playerField, gateField) {
    const city = this.city;
    let move = this.speed * dt;
    for (let guard = 0; move > 1e-6 && guard < 6; guard++) {
      const cx = Math.floor(this.x) + 0.5, cy = Math.floor(this.y) + 0.5;
      const d = DIRS[this.dir];
      const along = (cx - this.x) * d.x + (cy - this.y) * d.y;
      if (Math.abs(along) < 1e-5) {
        this.x = cx; this.y = cy;
        this.dir = this.chooseDir(Math.floor(cx), Math.floor(cy), playerField, gateField);
        if (this.dir < 0) { this.dir = 0; return; }
      }
      const dd = DIRS[this.dir];
      const toNext = Math.abs(along) < 1e-5 ? 1 : (along > 0 ? along : along + 1);
      const step = Math.min(move, toNext);
      this.x += dd.x * step;
      this.y += dd.y * step;
      move -= step;
    }
  }

  chooseDir(tx, ty, playerField, gateField) {
    const city = this.city;
    const options = [];
    for (let i = 0; i < 4; i++) {
      if (city.isStreet(tx + DIRS[i].x, ty + DIRS[i].y)) options.push(i);
    }
    if (!options.length) return -1;
    const reverse = (this.dir + 2) % 4;
    const forward = options.filter((o) => o !== reverse);

    const field = this.mode === 'chase' ? playerField : this.mode === 'gate' ? gateField : null;
    if (field) {
      // Step to the neighbour closest to the goal (U-turn allowed when chasing).
      const pool = this.mode === 'chase' ? options : (forward.length ? forward : options);
      let best = pool[0], bestD = Infinity;
      for (const o of pool) {
        const v = field[city.idx(tx + DIRS[o].x, ty + DIRS[o].y)];
        if (v < bestD) { bestD = v; best = o; }
      }
      return best;
    }
    // Patrol: random, but prefer to keep going straight.
    if (!forward.length) return reverse;
    if (forward.includes(this.dir) && this.rng.next() < 0.55) return this.dir;
    return this.rng.pick(forward);
  }
}
