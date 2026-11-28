// All tunable numbers live here so balancing never means hunting through code.
// Distances are in tiles, times in seconds, speeds in tiles per second.

export const TILE = 64;                 // world pixels per tile (render scale base)
export const VIEW_TILES = 9.5;          // how many tiles fit across the shorter screen side
export const PERSPECTIVE = 0.11;        // how far roofs lean away from the eye per unit of height
export const MAX_TILT = 0.35;           // max eye offset from tilt, as a fraction of the screen

export const MAP_SIZE = 27;             // odd number, map is MAP_SIZE x MAP_SIZE tiles

// Player
export const RUN_SPEED = 3.4;
export const GAS_MAX = 100;
export const GAS_BASE = 6;              // gas per grapple
export const GAS_PER_TILE = 2.6;        // extra gas per tile flown
export const GRAPPLE_RANGE = 7.5;       // max grapple distance
export const GRAPPLE_TIME_BASE = 0.28;  // flight time = base + perTile * distance
export const GRAPPLE_TIME_PER_TILE = 0.055;
export const GRAPPLE_LOCK_RADIUS = 1.1; // tap this close to a giant = attack it

// Pickups
export const GAS_CANISTER_AMOUNT = 35;
export const GAS_CANISTER_MAX = 4;
export const GAS_CANISTER_EVERY = 5.5;

// Surge
export const SURGE_PER_KILL = 34;       // three kills fill it
export const SURGE_DURATION = 9;
export const SURGE_SPEED_MULT = 1.5;

// Giants
export const GIANT_RADIUS = 0.42;       // body contact radius in tiles
export const BACK_ANGLE = 100;          // degrees from facing that count as "behind"
export const GRAB_RANGE = 1.25;         // inside the cone and this close = grabbed
export const LOSE_SIGHT_TIME = 4;       // seconds of chasing after losing sight

// Combat / scoring
export const COMBO_WINDOW = 4;
export const SCORE_KILL = 100;
export const SCORE_CANISTER = 25;
export const SCORE_LEVEL = 500;
export const SCORE_PER_SECOND_LEFT = 10;
export const GATE_BREACH_LIMIT = 3;

// The three objective types rotate. Difficulty climbs every level.
export const OBJECTIVES = ['extract', 'purge', 'gate'];

export const OBJECTIVE_TEXT = {
  extract: { name: 'Extraction', goal: 'Reach the flare across the city' },
  purge:   { name: 'Purge',      goal: 'Bring down every giant' },
  gate:    { name: 'Hold the gate', goal: 'Stop the giants from breaching the gate' },
};

// Returns the settings for a given level number (1-based).
export function difficulty(level) {
  const lap = Math.floor((level - 1) / OBJECTIVES.length); // 0 on first loop
  const objective = OBJECTIVES[(level - 1) % OBJECTIVES.length];
  const base = {
    extract: { giants: 5, time: 150 },
    purge:   { giants: 5, time: 180 },
    gate:    { giants: 3, time: 100, spawnEvery: 7 },
  }[objective];

  return {
    level,
    lap,
    objective,
    time: base.time,
    giants: base.giants + lap * 2 + (level > 1 ? 1 : 0),
    spawnEvery: base.spawnEvery ? Math.max(3, base.spawnEvery - lap * 1.2) : 0,
    giantPatrolSpeed: 1.35 + lap * 0.22 + level * 0.03,
    giantChaseSpeed: 2.35 + lap * 0.28 + level * 0.04,
    coneRange: 3.6 + lap * 0.5,
    coneHalfAngle: 32 + lap * 4,          // degrees
    gasStart: Math.max(55, 100 - lap * 15),
  };
}
