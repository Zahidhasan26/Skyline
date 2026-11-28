// Keyboard, mouse and touch input.
//   Swipe / arrow keys / WASD  -> run direction (free)
//   Tap / click                -> grapple to that point (costs gas)

const KEY_DIRS = {
  ArrowUp: 0, KeyW: 0,
  ArrowRight: 1, KeyD: 1,
  ArrowDown: 2, KeyS: 2,
  ArrowLeft: 3, KeyA: 3,
};

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.dirQueue = [];      // run directions waiting to be consumed (0..3)
    this.taps = [];          // screen points {x, y} waiting to be consumed
    this.pointer = { x: 0.5, y: 0.5 }; // normalised mouse position for desktop tilt
    this.enabled = false;
    this.onPause = null;

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' || e.code === 'KeyP') { this.onPause?.(); return; }
      if (!this.enabled) return;
      if (e.code in KEY_DIRS) { this.dirQueue.push(KEY_DIRS[e.code]); e.preventDefault(); }
    });

    canvas.addEventListener('mousemove', (e) => {
      this.pointer.x = e.clientX / window.innerWidth;
      this.pointer.y = e.clientY / window.innerHeight;
    });

    canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled || e.button !== 0) return;
      this.taps.push({ x: e.clientX, y: e.clientY });
    });

    // Touch: decide between tap and swipe on release.
    let start = null;
    canvas.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0];
      start = { x: t.clientX, y: t.clientY, time: performance.now() };
      e.preventDefault();
    }, { passive: false });

    canvas.addEventListener('touchmove', (e) => {
      if (!start || !this.enabled) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.x, dy = t.clientY - start.y;
      // Fire the swipe as soon as it is clear, so turns feel instant.
      if (Math.hypot(dx, dy) > 28) {
        this.dirQueue.push(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
        start = { ...start, swiped: true, x: t.clientX, y: t.clientY };
      }
      e.preventDefault();
    }, { passive: false });

    canvas.addEventListener('touchend', (e) => {
      if (!start || !this.enabled) { start = null; return; }
      const t = e.changedTouches[0];
      const moved = Math.hypot(t.clientX - start.x, t.clientY - start.y);
      if (!start.swiped && moved < 18 && performance.now() - start.time < 350) {
        this.taps.push({ x: t.clientX, y: t.clientY });
      }
      start = null;
      e.preventDefault();
    }, { passive: false });
  }

  clear() { this.dirQueue.length = 0; this.taps.length = 0; }
}
