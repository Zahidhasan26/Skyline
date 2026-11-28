// Everything visual. Reads game state, never changes it.
// World mapping: tile x -> three.js x, tile y -> three.js z, height -> y. 1 tile = 1 unit.
import * as THREE from 'three';
import { EffectComposer, RenderPass, UnrealBloomPass, OutputPass } from 'three';
import { GRAPPLE_LOCK_RADIUS } from './config.js';

const PALETTE = {
  background: '#3a2346',
  fog: '#5a3456',
  sun: '#ffb07a',
  sky: '#c9a8e0',
  groundLight: '#3a2440',
  street: '#5a4e66',
  sidewalk: '#7d7088',
  buildingTints: ['#d7b4cc', '#b3abd9', '#e8bfae', '#a9bbd9', '#e3c3a4', '#c7b0d6'],
  roof: '#a88aa8',
  cable: '#c8f7ff',
  blade: '#8af3ff',
  core: '#ff6a3d',
  cone: '#ff5a74',
  coneAlert: '#ff1f45',
  gas: '#5fe3d0',
  flare: '#ff5440',
  gate: '#7fe9ff',
};

const FLOORS_PER_UNIT = 2.5;  // window rows per world unit of height
const FACADE_TILES = 4;       // facade texture covers 4 tiles wide...
const FACADE_FLOORS = 8;      // ...and 8 floors tall
const TRAIL_MAX = 24;         // points in the grapple trail

// ---------- procedural textures ----------
function canvasTexture(w, h, draw, { repeat = false, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function facadeTextures(rng) {
  const W = 128 * FACADE_TILES, H = 128 * FACADE_FLOORS;
  const windows = [];
  for (let f = 0; f < FACADE_FLOORS; f++) {
    for (let t = 0; t < FACADE_TILES; t++) {
      for (let k = 0; k < 3; k++) {
        windows.push({ x: t * 128 + 14 + k * 38, y: f * 128 + 34, w: 26, h: 62, r: rng() });
      }
    }
  }
  const map = canvasTexture(W, H, (g) => {
    g.fillStyle = '#f1e7ec';
    g.fillRect(0, 0, W, H);
    for (let f = 0; f < FACADE_FLOORS; f++) {
      g.fillStyle = 'rgba(60,40,70,0.25)';
      g.fillRect(0, f * 128 + 112, W, 10);            // floor band
    }
    for (let t = 0; t <= FACADE_TILES; t++) {
      g.fillStyle = 'rgba(60,40,70,0.18)';
      g.fillRect(t * 128 - 3, 0, 6, H);                // pillars
    }
    for (const w of windows) {
      g.fillStyle = w.r < 0.12 ? '#14121a' : '#2c2a3a'; // a few broken/black windows
      g.fillRect(w.x, w.y, w.w, w.h);
      g.fillStyle = 'rgba(255,255,255,0.08)';
      g.fillRect(w.x, w.y, w.w, 6);
    }
    // grime streaks
    for (let i = 0; i < 160; i++) {
      g.fillStyle = `rgba(40,25,45,${0.04 + rng() * 0.08})`;
      g.fillRect(rng() * W, rng() * H, 2 + rng() * 4, 20 + rng() * 90);
    }
  }, { repeat: true });
  const lit = canvasTexture(W, H, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    for (const w of windows) {
      if (w.r > 0.12 && w.r < 0.22) {
        g.fillStyle = w.r < 0.2 ? '#ffb46a' : '#9fd8ff';
        g.globalAlpha = 0.45 + (w.r - 0.12) * 5;
        g.fillRect(w.x, w.y, w.w, w.h);
        g.globalAlpha = 1;
      }
    }
  }, { repeat: true });
  return { map, lit };
}

function roofTexture(rng) {
  return canvasTexture(128, 128, (g) => {
    g.fillStyle = '#b3a3b5';
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 500; i++) {
      g.fillStyle = `rgba(${rng() < 0.5 ? '40,30,50' : '255,240,240'},${rng() * 0.12})`;
      g.fillRect(rng() * 128, rng() * 128, 2, 2);
    }
    g.strokeStyle = 'rgba(50,35,60,0.55)';
    g.lineWidth = 8;
    g.strokeRect(4, 4, 120, 120);                      // parapet
  });
}

function glowTexture() {
  return canvasTexture(64, 64, (g) => {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.3, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  });
}

function groundTexture(city, rng) {
  const P = 48, n = city.size;
  return canvasTexture(P * n, P * n, (g) => {
    g.fillStyle = '#251d2b';
    g.fillRect(0, 0, P * n, P * n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!city.isStreet(x, y)) continue;
        const px = x * P, py = y * P;
        g.fillStyle = PALETTE.street;
        g.fillRect(px, py, P, P);
        // sidewalks along buildings
        g.fillStyle = PALETTE.sidewalk;
        const s = 7;
        if (city.isBuilding(x, y - 1)) g.fillRect(px, py, P, s);
        if (city.isBuilding(x, y + 1)) g.fillRect(px, py + P - s, P, s);
        if (city.isBuilding(x - 1, y)) g.fillRect(px, py, s, P);
        if (city.isBuilding(x + 1, y)) g.fillRect(px + P - s, py, s, P);
        // faded lane dashes on straight corridors
        g.fillStyle = 'rgba(230,180,110,0.28)';
        const horiz = city.isStreet(x - 1, y) && city.isStreet(x + 1, y) && city.isBuilding(x, y - 1) && city.isBuilding(x, y + 1);
        const vert = city.isStreet(x, y - 1) && city.isStreet(x, y + 1) && city.isBuilding(x - 1, y) && city.isBuilding(x + 1, y);
        if (horiz) g.fillRect(px + 8, py + P / 2 - 1, P / 2 - 8, 3);
        if (vert) g.fillRect(px + P / 2 - 1, py + 8, 3, P / 2 - 8);
        // grit
        for (let i = 0; i < 14; i++) {
          g.fillStyle = `rgba(${rng() < 0.5 ? '15,10,20' : '120,105,130'},${rng() * 0.25})`;
          g.fillRect(px + rng() * P, py + rng() * P, 2, 2);
        }
        if (rng() < 0.06) {                         // puddle
          g.fillStyle = 'rgba(140,110,170,0.35)';
          g.beginPath();
          g.ellipse(px + P * (0.3 + rng() * 0.4), py + P * (0.3 + rng() * 0.4), 6 + rng() * 8, 3 + rng() * 5, rng() * 3, 0, Math.PI * 2);
          g.fill();
        }
        if (rng() < 0.15) {                         // cracks
          g.strokeStyle = 'rgba(15,8,18,0.5)';
          g.lineWidth = 1;
          g.beginPath();
          let cx = px + rng() * P, cy = py + rng() * P;
          g.moveTo(cx, cy);
          for (let k = 0; k < 4; k++) { cx += (rng() - 0.5) * 18; cy += (rng() - 0.5) * 18; g.lineTo(cx, cy); }
          g.stroke();
        }
      }
    }
  });
}

// ---------- models ----------
function makePlayerModel() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const jacket = new THREE.MeshStandardMaterial({ color: '#2a3550', roughness: 0.7 });
  const skin = new THREE.MeshStandardMaterial({ color: '#e7c3a0', roughness: 0.8 });
  const metal = new THREE.MeshStandardMaterial({ color: '#9aa3b5', roughness: 0.35, metalness: 0.8 });
  const scarfMat = new THREE.MeshStandardMaterial({ color: '#ff8a3d', roughness: 0.6, emissive: '#ff6a1d', emissiveIntensity: 0.25 });
  const bladeMat = new THREE.MeshStandardMaterial({ color: PALETTE.blade, emissive: PALETTE.blade, emissiveIntensity: 2.2 });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.13, 4, 10), jacket);
  torso.position.y = 0.2;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 10), skin);
  head.position.y = 0.36;
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.069, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), new THREE.MeshStandardMaterial({ color: '#1d1620' }));
  hair.position.y = 0.365;
  const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, 0.2), scarfMat);
  scarf.geometry.translate(0, 0, -0.1);
  scarf.position.set(0, 0.3, -0.03);
  const tankL = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.18, 10), metal);
  tankL.rotation.x = Math.PI / 2;
  tankL.position.set(0.095, 0.15, -0.02);
  const tankR = tankL.clone(); tankR.position.x = -0.095;
  const bladeL = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.2), bladeMat);
  bladeL.position.set(0.13, 0.17, 0.08);
  const bladeR = bladeL.clone(); bladeR.position.x = -0.13;
  const legGeo = new THREE.CapsuleGeometry(0.03, 0.09, 3, 6);
  legGeo.translate(0, -0.06, 0);
  const legMat = new THREE.MeshStandardMaterial({ color: '#d9cdb8', roughness: 0.8 });
  const legL = new THREE.Mesh(legGeo, legMat); legL.position.set(0.04, 0.12, 0);
  const legR = new THREE.Mesh(legGeo, legMat); legR.position.set(-0.04, 0.12, 0);

  body.add(torso, head, hair, scarf, tankL, tankR, bladeL, bladeR, legL, legR);
  body.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  root.scale.setScalar(2.1);
  return { root, body, scarf, legL, legR, bladeL, bladeR };
}

function makeGiantModel(scale) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const skinMat = new THREE.MeshStandardMaterial({ color: '#4a3a4e', roughness: 0.85, flatShading: true });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#2b2130', roughness: 0.9, flatShading: true });
  const coreMat = new THREE.MeshStandardMaterial({ color: PALETTE.core, emissive: PALETTE.core, emissiveIntensity: 3 });

  const legGeo = new THREE.CapsuleGeometry(0.11, 0.5, 3, 7);
  legGeo.translate(0, -0.34, 0);
  const legL = new THREE.Mesh(legGeo, darkMat); legL.position.set(0.15, 0.78, 0);
  const legR = new THREE.Mesh(legGeo, darkMat); legR.position.set(-0.15, 0.78, 0);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.48, 4, 9), skinMat);
  torso.position.set(0, 1.25, 0.04);
  torso.rotation.x = 0.28;                          // hunched forward
  const shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.36, 9, 7), skinMat);
  shoulders.scale.set(1.25, 0.6, 0.8);
  shoulders.position.set(0, 1.55, 0.12);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 8), darkMat);
  head.scale.set(0.9, 1.2, 1);
  head.position.set(0, 1.82, 0.26);
  const armGeo = new THREE.CapsuleGeometry(0.085, 0.72, 3, 7);
  armGeo.translate(0, -0.42, 0);
  const armL = new THREE.Mesh(armGeo, skinMat); armL.position.set(0.42, 1.58, 0.12);
  const armR = new THREE.Mesh(armGeo, skinMat); armR.position.set(-0.42, 1.58, 0.12);
  // The glowing hollow on its back: the weak spot.
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), coreMat);
  core.position.set(0, 1.4, -0.2);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.03, 6, 16), darkMat);
  rim.position.copy(core.position);

  body.add(legL, legR, torso, shoulders, head, armL, armR, core, rim);
  body.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  root.scale.setScalar(scale);
  return { root, body, legL, legR, armL, armR, core, coreMat, skinMat, darkMat };
}

// Fan-shaped vision cone, rebuilt each frame so buildings clip it.
const CONE_RAYS = 18;
function makeCone() {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array((CONE_RAYS + 2) * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const idx = [];
  for (let i = 1; i <= CONE_RAYS; i++) idx.push(0, i + 1, i);
  geo.setIndex(idx);
  const mat = new THREE.MeshBasicMaterial({
    color: PALETTE.cone, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  return mesh;
}

// ---------- particles ----------
class Particles {
  constructor(max, size, texture, blending = THREE.AdditiveBlending) {
    this.max = max;
    this.items = [];
    this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(this.geo, new THREE.PointsMaterial({
      size, map: texture, vertexColors: true, transparent: true, depthWrite: false, blending, sizeAttenuation: true,
    }));
    this.points.frustumCulled = false;
  }
  emit(p) { if (this.items.length < this.max) this.items.push(p); }
  update(dt) {
    let n = 0;
    this.items = this.items.filter((p) => (p.life -= dt) > 0);
    for (const p of this.items) {
      p.vy += (p.g ?? 0) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const drag = p.drag ?? 0;
      p.vx *= 1 - drag * dt; p.vz *= 1 - drag * dt;
      const a = Math.min(1, p.life / p.fade);
      this.pos.set([p.x, p.y, p.z], n * 3);
      this.col.set([p.r * a, p.gc * a, p.b * a], n * 3);
      n++;
    }
    this.geo.setDrawRange(0, n);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}

// ---------- renderer ----------
export class Renderer {
  constructor(canvas, quality = 'high') {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.3;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PALETTE.background);
    this.scene.fog = new THREE.FogExp2(PALETTE.fog, 0.022);
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 120);
    this.camTarget = new THREE.Vector3();
    this.shake = 0;

    this.hemi = new THREE.HemisphereLight(PALETTE.sky, PALETTE.groundLight, 1.6);
    this.sun = new THREE.DirectionalLight(PALETTE.sun, 3.2);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -13; sc.right = 13; sc.top = 13; sc.bottom = -13; sc.near = 1; sc.far = 60;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.02;
    this.rim = new THREE.DirectionalLight('#7a8cff', 0.5);   // cool fill from the east
    this.scene.add(this.hemi, this.sun, this.sun.target, this.rim, this.rim.target);

    this.glowTex = glowTexture();
    this.embers = new Particles(260, 0.09, this.glowTex);
    this.fx = new Particles(500, 0.28, this.glowTex);
    this.scene.add(this.embers.points, this.fx.points);

    // Player
    this.player = makePlayerModel();
    this.scene.add(this.player.root);
    this.playerGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: '#ff9a4a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
    this.playerGlow.scale.setScalar(1.4);
    this.scene.add(this.playerGlow);
    this.shieldRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.025, 8, 40), new THREE.MeshBasicMaterial({ color: '#ffc06a', transparent: true, opacity: 0.8 }));
    this.shieldRing.rotation.x = Math.PI / 2;
    this.scene.add(this.shieldRing);
    this.playerShadow = this.blobShadow(0.25);
    this.scene.add(this.playerShadow);

    // Cables + flight trail
    // Cables are thin glowing cylinders (1px lines vanish on phone screens).
    const cableMat = new THREE.MeshBasicMaterial({ color: '#e6fbff' });
    const cableGeo = new THREE.CylinderGeometry(0.018, 0.018, 1, 6, 1, true);
    cableGeo.translate(0, 0.5, 0);
    const hookGeo = new THREE.SphereGeometry(0.06, 8, 6);
    this.cables = [0, 1].map(() => {
      const m = new THREE.Mesh(cableGeo, cableMat);
      m.frustumCulled = false;
      m.hook = new THREE.Mesh(hookGeo, new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      this.scene.add(m, m.hook);
      return m;
    });
    this._up = new THREE.Vector3(0, 1, 0);
    this._dir = new THREE.Vector3();
    this.trailPts = [];
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_MAX * 3), 3));
    this.trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: PALETTE.blade, transparent: true, opacity: 0.55 }));
    this.trail.frustumCulled = false;
    this.scene.add(this.trail);

    // Tap marker
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.36, 32), new THREE.MeshBasicMaterial({ color: PALETTE.cable, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.position.y = 0.03;
    this.scene.add(this.marker);
    this.markerLife = 0;

    this.giantViews = new Map();
    this.canisterViews = new Map();
    this.level = null;
    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.time = 0;

    this.setQuality(quality);
    this.resize();
  }

  setQuality(q) {
    this.quality = q;
    const high = q === 'high';
    // Phones have 3x screens but mobile GPUs; cap the pixel ratio to keep 60 fps.
    const mobile = matchMedia('(pointer: coarse)').matches;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, high ? (mobile ? 1.6 : 2) : 1.1));
    this.renderer.shadowMap.enabled = high;
    const shadowSize = mobile ? 1024 : 2048;
    this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    this.composer = null;
    if (high) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.75, 0.55, 0.78);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    this.bloom?.resolution.set(w / 2, h / 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // Portrait phones need the camera further back to see enough width.
    this.camDistance = Math.max(1.05, 0.72 / Math.min(1, this.camera.aspect * 1.15));
  }

  blobShadow(r) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 20), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.35, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.015;
    return m;
  }

  // Build the static city for a new level.
  buildLevel(game) {
    if (this.level) {
      this.scene.remove(this.level);
      this.level.traverse((o) => { o.geometry?.dispose(); if (o.material) [].concat(o.material).forEach((m) => { m.map?.dispose(); m.emissiveMap?.dispose(); m.dispose(); }); });
    }
    for (const v of this.giantViews.values()) this.scene.remove(v.root, v.cone, v.alert);
    for (const v of this.canisterViews.values()) this.scene.remove(v.group);
    this.giantViews.clear();
    this.canisterViews.clear();
    this.trailPts = [];

    const city = game.city;
    const n = city.size;
    let s = game.seed >>> 0;
    const rng = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    const level = new THREE.Group();
    this.level = level;

    // Ground
    const groundTex = groundTexture(city, rng);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(n, n), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.92, emissiveMap: groundTex, emissive: '#ffffff', emissiveIntensity: 0.32 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(n / 2, 0, n / 2);
    ground.receiveShadow = true;
    level.add(ground);
    this.ground = ground;
    // Endless dark ground beyond the city edge
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: '#1d1422', roughness: 1 }));
    outer.rotation.x = -Math.PI / 2;
    outer.position.set(n / 2, -0.01, n / 2);
    level.add(outer);

    // Buildings: hand-built faces, hidden faces culled.
    const side = { pos: [], nor: [], uv: [], col: [], idx: [] };
    const roof = { pos: [], nor: [], uv: [], col: [], idx: [] };
    const quad = (buf, o, u, v, nrm, uvs, color) => {
      const base = buf.pos.length / 3;
      const pts = [o, [o[0] + u[0], o[1] + u[1], o[2] + u[2]], [o[0] + u[0] + v[0], o[1] + u[1] + v[1], o[2] + u[2] + v[2]], [o[0] + v[0], o[1] + v[1], o[2] + v[2]]];
      for (let i = 0; i < 4; i++) {
        buf.pos.push(...pts[i]); buf.nor.push(...nrm); buf.uv.push(...uvs[i]); buf.col.push(color.r, color.g, color.b);
      }
      buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    const tints = PALETTE.buildingTints.map((c) => new THREE.Color(c));
    const roofCol = new THREE.Color(PALETTE.roof);
    const faces = [
      { dx: 1, dy: 0, o: (x, y) => [x + 1, 0, y + 1], u: [0, 0, -1], n: [1, 0, 0] },
      { dx: -1, dy: 0, o: (x, y) => [x, 0, y], u: [0, 0, 1], n: [-1, 0, 0] },
      { dx: 0, dy: 1, o: (x, y) => [x, 0, y + 1], u: [1, 0, 0], n: [0, 0, 1] },
      { dx: 0, dy: -1, o: (x, y) => [x + 1, 0, y], u: [-1, 0, 0], n: [0, 0, -1] },
    ];
    const roofTops = [];
    // A ring of filler towers outside the playable map so the city feels endless.
    const RING = 9;
    const outerH = new Map();
    const heightAt = (x, y) => {
      if (city.inBounds(x, y)) return city.isStreet(x, y) ? 0 : city.height(x, y);
      if (x < -RING || y < -RING || x >= n + RING || y >= n + RING) return 0;
      const key = x * 1000 + y;
      if (!outerH.has(key)) outerH.set(key, 1.5 + rng() * 2.6);
      return outerH.get(key);
    };
    for (let y = -RING; y < n + RING; y++) {
      for (let x = -RING; x < n + RING; x++) {
        const h = heightAt(x, y);
        if (h <= 0) continue;
        // Neighbouring building tiles share a "block" tint so blocks read as one building.
        const tint = tints[(((x * 7 + y * 13) >> 1) % tints.length + tints.length) % tints.length].clone().multiplyScalar(0.92 + rng() * 0.16);
        const uOff = Math.floor(rng() * FACADE_TILES);
        const vOff = Math.floor(rng() * FACADE_FLOORS);
        for (const f of faces) {
          const nh = heightAt(x + f.dx, y + f.dy);
          if (nh >= h) continue;
          const o = f.o(x, y); o[1] = nh;
          const v0 = (vOff + nh * FLOORS_PER_UNIT) / FACADE_FLOORS, v1 = (vOff + h * FLOORS_PER_UNIT) / FACADE_FLOORS;
          const u0 = uOff / FACADE_TILES, u1 = (uOff + 1) / FACADE_TILES;
          quad(side, o, f.u, [0, h - nh, 0], f.n, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], tint);
        }
        quad(roof, [x, h, y + 1], [1, 0, 0], [0, 0, -1], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], roofCol.clone().lerp(tint, 0.45).multiplyScalar(0.8 + rng() * 0.3));
        roofTops.push({ x, y, h });
      }
    }
    const toGeo = (b) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      g.setIndex(b.idx);
      g.computeBoundingSphere();
      return g;
    };
    const fac = facadeTextures(rng);
    const sideMesh = new THREE.Mesh(toGeo(side), new THREE.MeshStandardMaterial({
      map: fac.map, emissiveMap: fac.lit, emissive: '#ffffff', emissiveIntensity: 1.4,
      vertexColors: true, roughness: 0.82, metalness: 0.05,
    }));
    const roofMesh = new THREE.Mesh(toGeo(roof), new THREE.MeshStandardMaterial({ map: roofTexture(rng), vertexColors: true, roughness: 0.95 }));
    for (const m of [sideMesh, roofMesh]) { m.castShadow = true; m.receiveShadow = true; level.add(m); }
    this.buildingMeshes = [sideMesh, roofMesh];

    // Roof props: AC units, water tanks, antennas with blinking lights.
    const dummy = new THREE.Object3D();
    const props = { ac: [], tank: [], antenna: [] };
    for (const r of roofTops) {
      if (rng() < 0.55) props.ac.push({ x: r.x + 0.25 + rng() * 0.5, y: r.h + 0.07, z: r.y + 0.25 + rng() * 0.5, rot: rng() * 3 });
      if (rng() < 0.14) props.tank.push({ x: r.x + 0.5, y: r.h, z: r.y + 0.5 });
      if (r.h > 3 && rng() < 0.5) props.antenna.push({ x: r.x + 0.5, y: r.h, z: r.y + 0.5 });
    }
    const inst = (geo, mat, list, place) => {
      if (!list.length) return null;
      const m = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((p, i) => { place(dummy, p); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); });
      m.castShadow = true;
      level.add(m);
      return m;
    };
    inst(new THREE.BoxGeometry(0.24, 0.14, 0.18), new THREE.MeshStandardMaterial({ color: '#8d8696', roughness: 0.6, metalness: 0.4 }), props.ac,
      (d, p) => { d.position.set(p.x, p.y, p.z); d.rotation.set(0, p.rot, 0); d.scale.setScalar(1); });
    const tankGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.3, 12);
    tankGeo.translate(0, 0.27, 0);
    inst(tankGeo, new THREE.MeshStandardMaterial({ color: '#6b4c3f', roughness: 0.9 }), props.tank,
      (d, p) => { d.position.set(p.x, p.y, p.z); d.rotation.set(0, 0, 0); });
    const antGeo = new THREE.CylinderGeometry(0.015, 0.025, 0.9, 5);
    antGeo.translate(0, 0.45, 0);
    inst(antGeo, new THREE.MeshStandardMaterial({ color: '#555060' }), props.antenna,
      (d, p) => { d.position.set(p.x, p.y, p.z); });
    this.beaconMat = new THREE.MeshBasicMaterial({ color: '#ff3040' });
    inst(new THREE.SphereGeometry(0.04, 8, 6), this.beaconMat, props.antenna,
      (d, p) => { d.position.set(p.x, p.y + 0.92, p.z); });

    // Abandoned cars parked along streets.
    const cars = [];
    const startX = game.player.x, startY = game.player.y;
    for (const t of city.streetTiles()) {
      if (rng() > 0.13 || Math.hypot(t.x + 0.5 - startX, t.y + 0.5 - startY) < 2) continue;
      const horiz = city.isStreet(t.x - 1, t.y) || city.isStreet(t.x + 1, t.y);
      const off = (rng() < 0.5 ? -1 : 1) * 0.28;
      cars.push({
        x: t.x + 0.5 + (horiz ? (rng() - 0.5) * 0.4 : off),
        z: t.y + 0.5 + (horiz ? off : (rng() - 0.5) * 0.4),
        rot: (horiz ? 0 : Math.PI / 2) + (rng() - 0.5) * 0.5,
        color: new THREE.Color().setHSL(rng(), 0.25, 0.25 + rng() * 0.2),
      });
    }
    const carBody = new THREE.BoxGeometry(0.44, 0.12, 0.22); carBody.translate(0, 0.08, 0);
    const carTop = new THREE.BoxGeometry(0.24, 0.09, 0.2); carTop.translate(-0.02, 0.18, 0);
    const carMat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.3 });
    for (const geo of [carBody, carTop]) {
      const m = inst(geo, carMat, cars, (d, p) => { d.position.set(p.x, 0, p.z); d.rotation.set(0, p.rot, 0); });
      if (m) { cars.forEach((c, i) => m.setColorAt(i, c.color)); m.receiveShadow = true; }
    }

    // Objective set pieces.
    if (game.flare) {
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.35, 14, 16, 1, true),
        new THREE.MeshBasicMaterial({ color: PALETTE.flare, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      beam.position.set(game.flare.x, 7, game.flare.y);
      const pad = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.45, 32), new THREE.MeshBasicMaterial({ color: PALETTE.flare, side: THREE.DoubleSide }));
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(game.flare.x, 0.03, game.flare.y);
      const light = new THREE.PointLight(PALETTE.flare, 6, 6, 1.5);
      light.position.set(game.flare.x, 1, game.flare.y);
      level.add(beam, pad, light);
      this.flareBeam = beam;
    } else this.flareBeam = null;
    if (game.gate) {
      const gx = game.gate.x, gz = game.gate.y;
      const metal = new THREE.MeshStandardMaterial({ color: '#3e3a4a', metalness: 0.6, roughness: 0.4 });
      const glow = new THREE.MeshStandardMaterial({ color: PALETTE.gate, emissive: PALETTE.gate, emissiveIntensity: 2 });
      const pL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.6, 0.14), metal); pL.position.set(gx - 0.45, 0.8, gz);
      const pR = pL.clone(); pR.position.x = gx + 0.45;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.12, 0.14), metal); bar.position.set(gx, 1.6, gz);
      const line = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.02, 0.06), glow); line.position.set(gx, 0.02, gz);
      const light = new THREE.PointLight(PALETTE.gate, 4, 5, 1.5); light.position.set(gx, 1.2, gz);
      const barrier = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.5),
        new THREE.MeshBasicMaterial({ color: PALETTE.gate, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      barrier.position.set(gx, 0.78, gz);
      const stripL = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.5, 0.16), glow); stripL.position.set(gx - 0.45, 0.8, gz);
      const stripR = stripL.clone(); stripR.position.x = gx + 0.45;
      const halo = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.7, 40), new THREE.MeshBasicMaterial({ color: PALETTE.gate, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
      halo.rotation.x = -Math.PI / 2; halo.position.set(gx, 0.03, gz);
      for (const m of [pL, pR, bar]) m.castShadow = true;
      level.add(pL, pR, bar, line, light, barrier, stripL, stripR, halo);
      this.gateBarrier = barrier;
      this.gateGlow = glow;
    } else this.gateGlow = null;

    this.scene.add(level);

    // Seed ambient embers around the player.
    this.embers.items = [];
    // Snap camera to the player on level start.
    this.camTarget.set(game.player.x, 0, game.player.y);
  }

  giantView(g) {
    let v = this.giantViews.get(g.id);
    if (!v) {
      v = makeGiantModel(g.scale);
      v.cone = makeCone();
      v.alert = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.alertTexture(), transparent: true, depthWrite: false, depthTest: false }));
      v.alert.scale.setScalar(0.5);
      v.coreGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: PALETTE.core, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      v.coreGlow.scale.setScalar(0.9);
      v.core.add(v.coreGlow);
      this.scene.add(v.root, v.cone, v.alert);
      this.giantViews.set(g.id, v);
    }
    return v;
  }

  alertTexture() {
    if (!this._alertTex) {
      this._alertTex = canvasTexture(64, 64, (g) => {
        g.fillStyle = '#ff2a4a';
        g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#fff';
        g.font = 'bold 44px sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('!', 32, 35);
      });
    }
    return this._alertTex;
  }

  canisterView(c) {
    const key = `${c.tx},${c.ty}`;
    let v = this.canisterViews.get(key);
    if (!v) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.3, 14), new THREE.MeshStandardMaterial({ color: '#d8e4ea', metalness: 0.6, roughness: 0.3 }));
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.08, 14), new THREE.MeshStandardMaterial({ color: PALETTE.gas, emissive: PALETTE.gas, emissiveIntensity: 2 }));
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.31, 32), new THREE.MeshBasicMaterial({ color: PALETTE.gas, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.24;
      body.castShadow = true;
      group.add(body, band, ring);
      group.position.set(c.x, 0.27, c.y);
      this.scene.add(group);
      v = { group, ring };
      this.canisterViews.set(key, v);
    }
    return v;
  }

  // Convert a screen tap to a world point + a giant if one is under the finger.
  screenToWorld(sx, sy, game) {
    const ndc = new THREE.Vector2((sx / window.innerWidth) * 2 - 1, -(sy / window.innerHeight) * 2 + 1);
    // Giants: compare projected chest position with the tap (generous radius).
    let best = null, bestD = Infinity;
    const tmp = new THREE.Vector3();
    const pxPerUnit = window.innerHeight / (2 * Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.position.distanceTo(this.camTarget));
    for (const g of game.giants) {
      if (!g.alive) continue;
      for (const hgt of [0.4, 1.3]) {
        tmp.set(g.x, hgt * g.scale, g.y).project(this.camera);
        const dx = (tmp.x - ndc.x) * window.innerWidth / 2, dy = (tmp.y - ndc.y) * window.innerHeight / 2;
        const d = Math.hypot(dx, dy);
        if (d < GRAPPLE_LOCK_RADIUS * pxPerUnit * 0.75 && d < bestD) { bestD = d; best = g; }
      }
    }
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects([...this.buildingMeshes, this.ground], false);
    let point;
    if (hits.length) point = hits[0].point;
    else { point = new THREE.Vector3(); this.raycaster.ray.intersectPlane(this.groundPlane, point); }
    return { x: point.x, y: point.z, giant: best };
  }

  // Screen position of a world point (for UI popups and objective arrows).
  project(x, y, h = 0) {
    const v = new THREE.Vector3(x, h, y).project(this.camera);
    return {
      x: (v.x + 1) / 2 * window.innerWidth,
      y: (1 - v.y) / 2 * window.innerHeight,
      behind: v.z > 1,
    };
  }

  showMarker(x, y, ok) {
    this.marker.position.set(x, 0.03, y);
    this.marker.material.color.set(ok ? PALETTE.cable : '#ff4060');
    this.markerLife = 0.6;
  }

  handleEvent(e, game) {
    const p = game.player;
    if (e.type === 'kill') {
      const g = e.giant;
      for (let i = 0; i < 40; i++) {
        const a = Math.random() * Math.PI * 2, sp = 0.5 + Math.random() * 2.5;
        this.fx.emit({ x: g.x, y: 1.4 * g.scale, z: g.y, vx: Math.cos(a) * sp, vy: Math.random() * 2.5, vz: Math.sin(a) * sp, g: -3, drag: 1.5, life: 0.6 + Math.random() * 0.5, fade: 0.5, r: 1, gc: 0.45, b: 0.2 });
      }
      for (let i = 0; i < 30; i++) {
        this.fx.emit({ x: g.x + (Math.random() - 0.5) * 0.6, y: 0.3 + Math.random() * 1.5, z: g.y + (Math.random() - 0.5) * 0.6, vx: (Math.random() - 0.5) * 0.4, vy: 0.6 + Math.random(), vz: (Math.random() - 0.5) * 0.4, drag: 0.5, life: 1.6 + Math.random() * 1.4, fade: 1.2, r: 0.55, gc: 0.5, b: 0.6 });
      }
      this.shake = Math.max(this.shake, 0.25);
    } else if (e.type === 'lost' && e.reason === 'dead') {
      for (let i = 0; i < 50; i++) {
        const a = Math.random() * Math.PI * 2, sp = 1 + Math.random() * 3;
        this.fx.emit({ x: p.x, y: 0.3, z: p.y, vx: Math.cos(a) * sp, vy: Math.random() * 3, vz: Math.sin(a) * sp, g: -5, drag: 1, life: 0.8, fade: 0.6, r: 1, gc: 0.15, b: 0.25 });
      }
      this.shake = 0.6;
    } else if (e.type === 'pickup') {
      for (let i = 0; i < 24; i++) {
        const a = Math.random() * Math.PI * 2;
        this.fx.emit({ x: e.x, y: 0.3, z: e.y, vx: Math.cos(a) * 1.5, vy: 1 + Math.random() * 1.5, vz: Math.sin(a) * 1.5, g: -2, drag: 2, life: 0.6, fade: 0.5, r: 0.4, gc: 0.95, b: 0.85 });
      }
    } else if (e.type === 'surge' || e.type === 'shieldUsed') {
      for (let i = 0; i < 50; i++) {
        const a = (i / 50) * Math.PI * 2;
        this.fx.emit({ x: p.x, y: 0.3, z: p.y, vx: Math.cos(a) * 3, vy: 0.5, vz: Math.sin(a) * 3, drag: 2, life: 0.7, fade: 0.5, r: 1, gc: 0.7, b: 0.3 });
      }
      this.shake = Math.max(this.shake, 0.15);
    } else if (e.type === 'breach' && game.gate) {
      this.shake = Math.max(this.shake, 0.35);
      for (let i = 0; i < 40; i++) {
        const a = Math.random() * Math.PI * 2;
        this.fx.emit({ x: game.gate.x, y: 0.8, z: game.gate.y, vx: Math.cos(a) * 2, vy: Math.random() * 2, vz: Math.sin(a) * 2, g: -2, drag: 1, life: 0.9, fade: 0.6, r: 1, gc: 0.2, b: 0.3 });
      }
    }
  }

  updateCone(view, g, city) {
    const pos = view.cone.geometry.attributes.position.array;
    const range = g.settings.coneRange, half = (g.settings.coneHalfAngle * Math.PI) / 180;
    pos[0] = 0; pos[1] = 0; pos[2] = 0;
    for (let i = 0; i <= CONE_RAYS; i++) {
      const a = g.facing - half + (2 * half * i) / CONE_RAYS;
      const dx = Math.cos(a), dy = Math.sin(a);
      let d = 0.2;
      while (d < range && !city.isBuilding(Math.floor(g.x + dx * d), Math.floor(g.y + dy * d))) d += 0.12;
      d = Math.min(d, range);
      pos[(i + 1) * 3] = dx * d; pos[(i + 1) * 3 + 1] = 0; pos[(i + 1) * 3 + 2] = dy * d;
    }
    view.cone.geometry.attributes.position.needsUpdate = true;
    view.cone.position.set(g.x, 0.025, g.y);
  }

  render(game, dt, tilt) {
    this.time += dt;
    const p = game.player;
    const city = game.city;

    // --- camera: follows the player, tilts with the phone ---
    const k = 1 - Math.exp(-dt * 7);
    this.camTarget.x += (p.x - this.camTarget.x) * k;
    this.camTarget.z += (p.y - this.camTarget.z) * k;
    const d = this.camDistance;
    const off = new THREE.Vector3(tilt.x * 3.4 * d, 12 * d, (4.2 + tilt.y * 3.4) * d);
    this.camera.position.copy(this.camTarget).add(off);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      const s = this.shake * 0.5;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.z += (Math.random() - 0.5) * s;
    }
    this.camera.lookAt(this.camTarget.x, 0.4, this.camTarget.z);

    // Sun + shadow box follow the camera target.
    this.sun.position.set(this.camTarget.x - 12, 15, this.camTarget.z + 6);
    this.sun.target.position.copy(this.camTarget);
    this.rim.position.set(this.camTarget.x + 10, 8, this.camTarget.z - 6);
    this.rim.target.position.copy(this.camTarget);

    // --- player ---
    const pv = this.player;
    pv.root.visible = p.alive;
    pv.root.position.set(p.x, p.z, p.y);
    pv.root.rotation.y = Math.atan2(Math.cos(p.facing), Math.sin(p.facing));
    const running = !p.flying && p.dir >= 0 && game.state === 'playing';
    const ph = p.runPhase * 14;
    pv.legL.rotation.x = running ? Math.sin(ph) * 0.8 : p.flying ? -0.6 : 0;
    pv.legR.rotation.x = running ? -Math.sin(ph) * 0.8 : p.flying ? 0.3 : 0;
    pv.body.rotation.x = p.flying ? 0.7 : running ? 0.2 : 0;
    pv.body.position.y = running ? Math.abs(Math.sin(ph)) * 0.03 : 0;
    pv.scarf.rotation.y = Math.sin(this.time * 9) * 0.3;
    pv.scarf.rotation.x = p.flying ? 0.6 : running ? 0.35 : -0.5;
    this.playerShadow.position.set(p.x, 0.015, p.y);
    this.playerShadow.scale.setScalar(1 / (1 + p.z * 0.6));
    this.playerShadow.visible = p.alive;
    this.playerGlow.position.set(p.x, p.z + 0.3, p.y);
    this.playerGlow.material.opacity = p.surge > 0 ? 0.55 + Math.sin(this.time * 12) * 0.15 : 0;
    this.shieldRing.visible = p.shield && p.alive;
    this.shieldRing.position.set(p.x, p.z + 0.15, p.y);
    this.shieldRing.rotation.z = this.time * 2;

    // Cables while flying.
    const f = p.flight;
    for (let i = 0; i < 2; i++) {
      const c = this.cables[i];
      c.visible = c.hook.visible = !!f;
      if (f) {
        const a = f.anchors[i];
        // Cable shoots out during the first 15% of the flight, then stays taut.
        const reach = Math.min(1, f.t / 0.15);
        c.position.set(p.x + (i ? -0.15 : 0.15), p.z + 0.35, p.y);
        this._dir.set(a.x - c.position.x, a.z - c.position.y, a.y - c.position.z);
        const len = this._dir.length() * reach;
        c.quaternion.setFromUnitVectors(this._up, this._dir.normalize());
        c.scale.set(1, len, 1);
        c.hook.position.copy(c.position).addScaledVector(this._dir, len);
      }
    }
    // Trail behind the player while flying or surging.
    if (f || p.surge > 0) this.trailPts.push(new THREE.Vector3(p.x, p.z + 0.25, p.y));
    if (this.trailPts.length > TRAIL_MAX || (!f && p.surge <= 0 && this.trailPts.length)) this.trailPts.shift();
    const tp = this.trail.geometry.attributes.position;
    this.trailPts.forEach((v, i) => tp.setXYZ(i, v.x, v.y, v.z));
    tp.needsUpdate = true;
    this.trail.geometry.setDrawRange(0, this.trailPts.length);
    this.trail.visible = this.trailPts.length > 1;
    // Surge sparks
    if (p.surge > 0 && Math.random() < 0.6) {
      this.fx.emit({ x: p.x, y: p.z + 0.2, z: p.y, vx: (Math.random() - 0.5), vy: 1.2, vz: (Math.random() - 0.5), drag: 1, life: 0.5, fade: 0.4, r: 1, gc: 0.6, b: 0.2 });
    }

    // --- giants ---
    const seen = new Set();
    for (const g of game.giants) {
      seen.add(g.id);
      const v = this.giantView(g);
      v.root.position.set(g.x, 0, g.y);
      v.root.rotation.y = Math.atan2(Math.cos(g.facing), Math.sin(g.facing));
      if (g.alive) {
        const ph2 = g.walkPhase;
        v.legL.rotation.x = Math.sin(ph2) * 0.5;
        v.legR.rotation.x = -Math.sin(ph2) * 0.5;
        v.armL.rotation.x = -Math.sin(ph2) * 0.35 + (g.mode === 'chase' ? -0.6 : 0);
        v.armR.rotation.x = Math.sin(ph2) * 0.35 + (g.mode === 'chase' ? -0.6 : 0);
        v.body.position.y = Math.abs(Math.cos(ph2)) * 0.05;
        v.body.rotation.x = g.mode === 'chase' ? 0.2 : 0;
        v.body.rotation.z = 0;
        v.coreMat.emissiveIntensity = 2.5 + Math.sin(this.time * 4 + g.id) * 0.8;
        v.cone.visible = true;
        this.updateCone(v, g, city);
        const alert = g.mode === 'chase';
        v.cone.material.color.set(alert ? PALETTE.coneAlert : PALETTE.cone);
        v.cone.material.opacity = alert ? 0.3 : 0.16;
        v.alert.visible = alert;
        v.alert.position.set(g.x, 2.4 * g.scale + Math.sin(this.time * 8) * 0.05, g.y);
      } else {
        // Collapse forward, cool the core, sink.
        const t = Math.min(1, g.deadTime / 0.9);
        v.body.rotation.x = t * 1.45;
        v.body.position.y = -Math.max(0, g.deadTime - 2) * 0.6;
        v.coreMat.emissiveIntensity = Math.max(0, 3 * (1 - g.deadTime));
        v.coreGlow.visible = g.deadTime < 1;
        v.cone.visible = false;
        v.alert.visible = false;
        if (Math.random() < 0.3 && g.deadTime < 3) {
          this.fx.emit({ x: g.x + (Math.random() - 0.5), y: 0.4, z: g.y + (Math.random() - 0.5), vx: 0, vy: 0.8, vz: 0, life: 1.2, fade: 1, r: 0.45, gc: 0.42, b: 0.5 });
        }
      }
    }
    for (const [id, v] of this.giantViews) {
      if (!seen.has(id)) { this.scene.remove(v.root, v.cone, v.alert); this.giantViews.delete(id); }
    }

    // --- canisters ---
    const keys = new Set();
    for (const c of game.canisters) {
      const key = `${c.tx},${c.ty}`;
      keys.add(key);
      const v = this.canisterView(c);
      v.group.rotation.y = this.time * 1.5;
      v.group.position.y = 0.27 + Math.sin(this.time * 3 + c.tx) * 0.05;
      const pop = Math.min(1, c.age * 4);
      v.group.scale.setScalar(pop);
    }
    for (const [key, v] of this.canisterViews) {
      if (!keys.has(key)) { this.scene.remove(v.group); this.canisterViews.delete(key); }
    }

    // --- set pieces ---
    if (this.flareBeam) this.flareBeam.material.opacity = 0.28 + Math.sin(this.time * 3) * 0.08;
    if (this.gateGlow) {
      this.gateGlow.emissiveIntensity = 1.5 + Math.sin(this.time * 4) * 0.5;
      this.gateBarrier.material.opacity = (0.22 + Math.sin(this.time * 5) * 0.08) * (1 - game.breaches / 3 * 0.6);
    }
    if (this.beaconMat) this.beaconMat.color.set(Math.sin(this.time * 3) > 0.6 ? '#ff3040' : '#3a0a10');

    // Tap marker
    if (this.markerLife > 0) {
      this.markerLife -= dt;
      const t = 1 - this.markerLife / 0.6;
      this.marker.scale.setScalar(0.6 + t * 0.8);
      this.marker.material.opacity = (1 - t) * 0.9;
    } else this.marker.material.opacity = 0;

    // Ambient embers drifting up through the city.
    while (this.embers.items.length < 200) {
      this.embers.emit({
        x: this.camTarget.x + (Math.random() - 0.5) * 22, y: Math.random() * 5, z: this.camTarget.z + (Math.random() - 0.5) * 22,
        vx: 0.15 + Math.random() * 0.2, vy: 0.15 + Math.random() * 0.25, vz: (Math.random() - 0.5) * 0.1,
        life: 4 + Math.random() * 5, fade: 2, r: 1, gc: 0.55 + Math.random() * 0.2, b: 0.25,
      });
    }
    this.embers.update(dt);
    this.fx.update(dt);

    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }
}
