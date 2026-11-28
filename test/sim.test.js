// Headless logic tests: run levels with scripted input and check the rules.
import { Game } from '../js/game.js';
import { City } from '../js/maze.js';
import { makeRng } from '../js/rng.js';
import * as C from '../js/config.js';

let failed = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failed++; };

// 1. Every generated city is fully connected.
for (let s = 1; s <= 30; s++) {
  const city = new City(C.MAP_SIZE, makeRng(s));
  const streets = city.streetTiles();
  const field = city.bfs(streets[0].x, streets[0].y);
  if (!streets.every((t) => field[city.idx(t.x, t.y)] !== Infinity)) { ok(false, `city ${s} connected`); break; }
}
ok(true, '30 cities are fully connected');

// 2. Each objective sets up correctly.
for (let lvl = 1; lvl <= 6; lvl++) {
  const g = new Game(lvl, 0, 42);
  ok(g.giants.length > 0 || g.objective === 'gate', `level ${lvl} (${g.objective}) spawns ${g.giants.length} giants`);
  if (g.objective === 'extract') ok(!!g.flare, 'extract has a flare');
  if (g.objective === 'gate') ok(!!g.gate, 'gate level has a gate');
}

// 3. Running never leaves the streets.
{
  const g = new Game(2, 0, 7);
  g.giants = [];
  let offStreet = 0;
  for (let i = 0; i < 60 * 60; i++) {
    if (i % 20 === 0) g.runDir(Math.floor(Math.random() * 4));
    g.update(1 / 60);
    if (!g.city.isStreet(Math.floor(g.player.x), Math.floor(g.player.y))) offStreet++;
  }
  ok(offStreet === 0, `player stays on streets (off-street frames: ${offStreet})`);
}

// 4. Backstab from behind kills; walking into the front kills you.
{
  const g = new Game(2, 0, 9);
  const giant = g.giants[0];
  g.giants = [giant];
  giant.facing = 0; // facing +x
  const behind = g.attackAngle(giant, giant.x - 1, giant.y);
  const front = g.attackAngle(giant, giant.x + 1, giant.y);
  ok(behind > C.BACK_ANGLE, `attacker behind counts as back (${behind.toFixed(0)}°)`);
  ok(front < C.BACK_ANGLE, `attacker in front counts as front (${front.toFixed(0)}°)`);
  g.strike(giant, giant.x - 1, giant.y);
  ok(!giant.alive && g.levelKills === 1, 'backstab kills the giant');
  const g2 = new Game(2, 0, 9);
  const giant2 = g2.giants[0];
  giant2.facing = 0;
  g2.strike(giant2, giant2.x + 1, giant2.y);
  ok(g2.state === 'dead', 'front strike kills the player');
}

// 5. Grapple costs gas and lands on a street.
{
  const g = new Game(1, 0, 11);
  g.giants = [];
  const before = g.player.gas;
  g.tapAt(g.player.x + 3, g.player.y - 3, null);
  for (let i = 0; i < 120; i++) g.update(1 / 60);
  ok(g.player.gas < before, `grapple spends gas (${before} -> ${g.player.gas.toFixed(1)})`);
  ok(g.city.isStreet(Math.floor(g.player.x), Math.floor(g.player.y)), 'grapple lands on a street');
  ok(!g.player.flying, 'grapple finishes');
}

// 6. Idle player on a purge level eventually gets caught or times out.
{
  const g = new Game(2, 0, 3);
  for (let i = 0; i < 60 * 200 && g.state === 'playing'; i++) g.update(1 / 60);
  ok(g.state !== 'playing', `idle player run ends (${g.state})`);
}

// 7. Gate level: giants march to the gate and breach.
{
  const g = new Game(3, 0, 5);
  g.player.x = 1.5; g.player.y = 1.5; // hide in a corner far away
  let breached = false;
  for (let i = 0; i < 60 * 120 && g.state === 'playing'; i++) {
    g.update(1 / 60);
    for (const e of g.events) if (e.type === 'breach') breached = true;
    g.events.length = 0;
  }
  ok(breached || g.state === 'dead', `gate giants reach the gate (state ${g.state})`);
}

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
