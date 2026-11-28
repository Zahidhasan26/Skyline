// City generation and grid queries.
// Grid values: 0 = street, 1 = building. Coordinates are tile units.

export const STREET = 0;
export const BUILDING = 1;

export const DIRS = [
  { x: 0, y: -1 }, // up
  { x: 1, y: 0 },  // right
  { x: 0, y: 1 },  // down
  { x: -1, y: 0 }, // left
];

export class City {
  constructor(size, rng) {
    this.size = size;
    this.rng = rng;
    this.grid = new Uint8Array(size * size).fill(BUILDING);
    this.heights = new Float32Array(size * size);
    this.generate();
  }

  idx(x, y) { return y * this.size + x; }
  inBounds(x, y) { return x >= 0 && y >= 0 && x < this.size && y < this.size; }
  isStreet(x, y) { return this.inBounds(x, y) && this.grid[this.idx(x, y)] === STREET; }
  isBuilding(x, y) { return !this.isStreet(x, y); }
  height(x, y) { return this.inBounds(x, y) ? this.heights[this.idx(x, y)] : 0; }

  generate() {
    const { size, rng } = this;
    const carve = (x, y) => { this.grid[this.idx(x, y)] = STREET; };

    // 1. Perfect maze with recursive backtracker on odd cells.
    const stack = [[1, 1]];
    carve(1, 1);
    while (stack.length) {
      const [cx, cy] = stack[stack.length - 1];
      const options = rng.shuffle(DIRS.slice()).filter((d) => {
        const nx = cx + d.x * 2, ny = cy + d.y * 2;
        return nx > 0 && ny > 0 && nx < size - 1 && ny < size - 1 && this.isBuilding(nx, ny);
      });
      if (!options.length) { stack.pop(); continue; }
      const d = options[0];
      carve(cx + d.x, cy + d.y);
      carve(cx + d.x * 2, cy + d.y * 2);
      stack.push([cx + d.x * 2, cy + d.y * 2]);
    }

    // 2. Braid: remove most dead ends so the city loops like Pac-Man.
    for (let y = 1; y < size - 1; y += 2) {
      for (let x = 1; x < size - 1; x += 2) {
        if (this.openNeighbours(x, y).length === 1 && rng.next() < 0.85) {
          const walls = rng.shuffle(DIRS.slice()).filter((d) => {
            const wx = x + d.x, wy = y + d.y;
            return wx > 0 && wy > 0 && wx < size - 1 && wy < size - 1 && this.isBuilding(wx, wy);
          });
          if (walls.length) carve(x + walls[0].x, y + walls[0].y);
        }
      }
    }
    // A few extra random openings for more loops.
    for (let i = 0; i < size; i++) {
      const x = rng.int(1, size - 2), y = rng.int(1, size - 2);
      if ((x + y) % 2 === 1 && this.isBuilding(x, y)) carve(x, y);
    }

    // 3. Plazas: open 3x3 squares for breathing room.
    for (let i = 0; i < 3; i++) {
      const px = rng.int(3, size - 6), py = rng.int(3, size - 6);
      for (let y = py; y < py + 3; y++) for (let x = px; x < px + 3; x++) carve(x, y);
    }

    // 4. Building heights. Taller towers toward the centre for a downtown feel.
    const c = (size - 1) / 2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (this.isStreet(x, y)) continue;
        const centre = 1 - Math.hypot(x - c, y - c) / (c * 1.45);
        const edge = x === 0 || y === 0 || x === size - 1 || y === size - 1;
        // Kept lower than the giants (~2.5) so giants loom over the rooftops.
        let h = 0.9 + rng.next() * 0.9 + Math.max(0, centre) * 1.3;
        if (rng.next() < 0.07) h += 1.3;           // occasional skyscraper
        if (edge) h = 2.2 + rng.next() * 1.4;      // tall city wall around the map
        this.heights[this.idx(x, y)] = h;
      }
    }
  }

  openNeighbours(x, y) {
    return DIRS.filter((d) => this.isStreet(x + d.x, y + d.y));
  }

  streetTiles() {
    const out = [];
    for (let y = 0; y < this.size; y++)
      for (let x = 0; x < this.size; x++)
        if (this.isStreet(x, y)) out.push({ x, y });
    return out;
  }

  // Breadth-first distance field from a tile. Unreachable = Infinity.
  bfs(sx, sy) {
    const dist = new Float32Array(this.size * this.size).fill(Infinity);
    if (!this.isStreet(sx, sy)) return dist;
    const queue = [sx, sy];
    dist[this.idx(sx, sy)] = 0;
    for (let head = 0; head < queue.length; head += 2) {
      const x = queue[head], y = queue[head + 1];
      const d = dist[this.idx(x, y)] + 1;
      for (const dir of DIRS) {
        const nx = x + dir.x, ny = y + dir.y;
        if (this.isStreet(nx, ny) && dist[this.idx(nx, ny)] > d) {
          dist[this.idx(nx, ny)] = d;
          queue.push(nx, ny);
        }
      }
    }
    return dist;
  }

  // Ray-march between two points (tile units). Buildings block sight.
  lineOfSight(ax, ay, bx, by) {
    const dist = Math.hypot(bx - ax, by - ay);
    const steps = Math.ceil(dist / 0.2);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this.isBuilding(Math.floor(ax + (bx - ax) * t), Math.floor(ay + (by - ay) * t))) return false;
    }
    return true;
  }

  // Nearest street tile to a world point (spiral search).
  nearestStreet(px, py) {
    const tx = Math.floor(px), ty = Math.floor(py);
    let best = null, bestD = Infinity;
    for (let r = 0; r < 4 && !best; r++) {
      for (let y = ty - r; y <= ty + r; y++) {
        for (let x = tx - r; x <= tx + r; x++) {
          if (!this.isStreet(x, y)) continue;
          const d = Math.hypot(x + 0.5 - px, y + 0.5 - py);
          if (d < bestD) { bestD = d; best = { x, y }; }
        }
      }
    }
    return best;
  }
}
