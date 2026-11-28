// Camera tilt from the phone's gyroscope (or the mouse on desktop).
// Output: tilt.x and tilt.y in -1..1, smoothed.

export class Tilt {
  constructor(input) {
    this.input = input;
    this.x = 0;
    this.y = 0;
    this.target = { x: 0, y: 0 };
    this.enabled = true;
    this.hasGyro = false;
    this.baseline = null;
    this._onOrient = (e) => this.handle(e);
  }

  // iOS needs permission requested from inside a tap handler.
  async requestPermission() {
    const DOE = window.DeviceOrientationEvent;
    if (!DOE) return false;
    try {
      if (typeof DOE.requestPermission === 'function') {
        const res = await DOE.requestPermission();
        if (res !== 'granted') return false;
      }
      window.addEventListener('deviceorientation', this._onOrient);
      return true;
    } catch {
      return false;
    }
  }

  handle(e) {
    if (e.beta == null || e.gamma == null) return;
    this.hasGyro = true;
    // Remember how the player was holding the phone at the start.
    if (!this.baseline) this.baseline = { beta: e.beta, gamma: e.gamma };
    const clamp = (v) => Math.max(-1, Math.min(1, v));
    this.target.x = clamp((e.gamma - this.baseline.gamma) / 25);
    this.target.y = clamp((e.beta - this.baseline.beta) / 25);
  }

  recenter() { this.baseline = null; }

  update(dt) {
    if (!this.enabled) { this.target.x = 0; this.target.y = 0; }
    else if (!this.hasGyro) {
      // Desktop: gentle tilt toward the mouse.
      this.target.x = (this.input.pointer.x - 0.5) * 1.2;
      this.target.y = (this.input.pointer.y - 0.5) * 1.2;
    }
    const k = 1 - Math.exp(-dt * 6);
    this.x += (this.target.x - this.x) * k;
    this.y += (this.target.y - this.y) * k;
  }
}
