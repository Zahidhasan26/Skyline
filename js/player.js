// The player: Pac-Man style street running plus grapple flights over rooftops.
import {
  RUN_SPEED, GAS_MAX, GAS_BASE, GAS_PER_TILE, GRAPPLE_RANGE,
  GRAPPLE_TIME_BASE, GRAPPLE_TIME_PER_TILE, SURGE_SPEED_MULT,
} from './config.js';
import { DIRS } from './maze.js';

export class Player {
  constructor(city, tx, ty, gas) {
    this.city = city;
    this.x = tx + 0.5;          // centre position in tile units
    this.y = ty + 0.5;
    this.z = 0;                 // height above street while flying
    this.dir = -1;              // current run direction, -1 = standing
    this.nextDir = -1;          // buffered direction (applied at a tile centre)
    this.facing = 0;            // radians, for drawing
    this.gas = gas ?? GAS_MAX;
    this.alive = true;
    this.flight = null;         // active grapple, see startGrapple()
    this.surge = 0;             // seconds of Surge left
    this.shield = false;        // Surge front-kill shield
    this.runPhase = 0;          // animation clock
  }

  get flying() { return this.flight !== null; }
  get speed() { return RUN_SPEED * (this.surge > 0 ? SURGE_SPEED_MULT : 1); }

  queueDir(d) { this.nextDir = d; }

  gasCost(dist) { return this.surge > 0 ? 0 : GAS_BASE + GAS_PER_TILE * dist; }

  // Try to launch toward a target point. Returns a reason string on failure.
  startGrapple(tx, ty, targetGiant = null) {
    if (this.flying) return 'busy';
    const dist = Math.hypot(tx - this.x, ty - this.y);
    if (dist < 0.6) return 'tooClose';
    if (dist > GRAPPLE_RANGE) return 'tooFar';
    const cost = this.gasCost(dist);
    if (cost > this.gas) return 'noGas';
    this.gas -= cost;
    this.flight = {
      sx: this.x, sy: this.y,
      tx, ty,
      t: 0,
      duration: GRAPPLE_TIME_BASE + GRAPPLE_TIME_PER_TILE * dist,
      peak: 0.9 + dist * 0.22,           // arc height above the street
      giant: targetGiant,
      anchors: this.pickAnchors(this.x, this.y, tx, ty),
    };
    this.dir = -1;
    this.nextDir = -1;
    this.facing = Math.atan2(ty - this.y, tx - this.x);
    return null;
  }

  // Two cable anchors: rooftop corners near the flight path, one on each side.
  pickAnchors(sx, sy, tx, ty) {
    const city = this.city;
    const mx = (sx + tx) / 2, my = (sy + ty) / 2;
    const dx = tx - sx, dy = ty - sy;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;           // perpendicular to path
    const anchors = [];
    for (const side of [1, -1]) {
      let best = null, bestScore = -Infinity;
      for (let oy = -4; oy <= 4; oy++) {
        for (let ox = -4; ox <= 4; ox++) {
          const bx = Math.floor(mx) + ox, by = Math.floor(my) + oy;
          if (!city.inBounds(bx, by) || !city.isBuilding(bx, by)) continue;
          const cx = bx + 0.5, cy = by + 0.5;
          const sideDot = (cx - mx) * nx + (cy - my) * ny;
          if (sideDot * side <= 0.2) continue;
          // Prefer tall buildings a bit ahead of the midpoint.
          const ahead = ((cx - mx) * dx + (cy - my) * dy) / len;
          const score = city.height(bx, by) * 1.4 - Math.abs(sideDot) * 0.6 + ahead * 0.3;
          if (score > bestScore) { bestScore = score; best = { x: cx, y: cy, z: city.height(bx, by) }; }
        }
      }
      anchors.push(best ?? { x: mx + nx * side * 2, y: my + ny * side * 2, z: 3 });
    }
    return anchors;
  }

  update(dt) {
    this.runPhase += dt;
    if (this.surge > 0) {
      this.surge = Math.max(0, this.surge - dt);
      if (this.surge === 0) this.shield = false;
    }
    if (this.flying) this.updateFlight(dt);
    else this.updateRun(dt);
  }

  updateFlight(dt) {
    const f = this.flight;
    f.t += dt / f.duration;
    // A tracked giant pulls the landing point with it.
    if (f.giant && f.giant.alive) { f.tx = f.giant.x; f.ty = f.giant.y; }
    const t = Math.min(1, f.t);
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    this.x = f.sx + (f.tx - f.sx) * ease;
    this.y = f.sy + (f.ty - f.sy) * ease;
    this.z = Math.sin(Math.PI * t) * f.peak;
    if (t >= 1) {
      this.z = 0;
      const landedOn = f.giant;
      this.flight = null;
      // Snap to the nearest street centre so running resumes cleanly.
      const s = this.city.nearestStreet(this.x, this.y);
      if (s && !landedOn) { this.x = s.x + 0.5; this.y = s.y + 0.5; }
      this.justLanded = { giant: landedOn, fromX: f.sx, fromY: f.sy };
    }
  }

  updateRun(dt) {
    const city = this.city;
    if (!city.isStreet(Math.floor(this.x), Math.floor(this.y))) {
      // e.g. after landing on a giant: hop back to the nearest street.
      const s = city.nearestStreet(this.x, this.y);
      if (s) { this.x = s.x + 0.5; this.y = s.y + 0.5; }
      return;
    }
    // Reversing is allowed mid-tile, so dodging feels instant.
    if (this.dir >= 0 && this.nextDir === (this.dir + 2) % 4) {
      this.dir = this.nextDir;
      this.nextDir = -1;
    }
    let move = this.speed * dt;
    for (let guard = 0; move > 1e-6 && guard < 8; guard++) {
      const cx = Math.floor(this.x) + 0.5, cy = Math.floor(this.y) + 0.5;
      const tx = Math.floor(this.x), ty = Math.floor(this.y);
      const open = (d) => d >= 0 && city.isStreet(tx + DIRS[d].x, ty + DIRS[d].y);

      // Distance to this tile's centre along the run direction (+ = ahead).
      const along = this.dir >= 0 ? (cx - this.x) * DIRS[this.dir].x + (cy - this.y) * DIRS[this.dir].y : 0;
      const atCentre = this.dir < 0 || Math.abs(along) < 1e-5;

      if (atCentre) {
        this.x = cx; this.y = cy;
        if (open(this.nextDir)) { this.dir = this.nextDir; this.nextDir = -1; }
        else if (!open(this.dir)) { this.dir = -1; return; }
      }
      const d = DIRS[this.dir];
      const toNext = atCentre ? 1 : (along > 0 ? along : along + 1);
      const step = Math.min(move, toNext);
      this.x += d.x * step;
      this.y += d.y * step;
      move -= step;
    }
    if (this.dir >= 0) this.facing = Math.atan2(DIRS[this.dir].y, DIRS[this.dir].x);
  }
}
