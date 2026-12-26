import * as THREE from "three";

/**
 * The parts every 3D scene on the site shares: the coin, the paper, the light,
 * and one renderer that draws all the smaller scenes.
 *
 * Only the opening has a graphics context of its own. Everything below it is
 * drawn by a single off-page renderer and copied into ordinary canvases, so
 * adding a scene never adds a context, a light studio or a second loop. A
 * scene that is off screen costs nothing.
 */

export const COIN_H = 0.124;
export const STEP = 0.131;
export const RADIUS = 0.48;

export const clamp = (v: number, a = 0, b = 1) => Math.min(Math.max(v, a), b);
export const outCubic = (t: number) => 1 - (1 - t) ** 3;
export const inOut = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

export function coinGeometry(segments: number, milling = 0.009) {
  const h = COIN_H / 2;
  const profile = [
    [0, -h + 0.014],
    [RADIUS * 0.8, -h + 0.014],
    [RADIUS * 0.84, -h],
    [RADIUS * 0.965, -h],
    [RADIUS, -h + 0.014],
    [RADIUS, h - 0.014],
    [RADIUS * 0.965, h],
    [RADIUS * 0.84, h],
    [RADIUS * 0.8, h - 0.014],
    [0, h - 0.014],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(profile, segments);
  // A milled edge: every other vertex on the rim sits slightly further in.
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const ring = Math.floor(i / profile.length);
    const p = i % profile.length;
    if ((p === 4 || p === 5) && ring % 2 === 1) {
      pos.setX(i, pos.getX(i) * (1 - milling));
      pos.setZ(i, pos.getZ(i) * (1 - milling));
    }
  }
  geo.computeVertexNormals();
  // The first and last ring meet; share their normals or the join shows.
  const nor = geo.attributes.normal;
  const n = new THREE.Vector3();
  const far = segments * profile.length;
  for (let p = 0; p < profile.length; p++) {
    n.fromBufferAttribute(nor, p)
      .add(new THREE.Vector3().fromBufferAttribute(nor, far + p))
      .normalize();
    nor.setXYZ(p, n.x, n.y, n.z);
    nor.setXYZ(far + p, n.x, n.y, n.z);
  }
  return geo;
}

/** The face of the first coin: rising bars and an arrow, as on the logo. */
export function coinFace() {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, 512, 512);
  g.filter = "blur(2px)";
  g.fillStyle = g.strokeStyle = "#fff";
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    g.beginPath();
    g.arc(256 + Math.cos(a) * 236, 256 + Math.sin(a) * 236, 5, 0, 7);
    g.fill();
  }
  [
    [130, 78],
    [196, 112],
    [262, 150],
    [328, 196],
  ].forEach(([x, h]) => g.fillRect(x, 368 - h, 46, h));
  g.lineWidth = 17;
  g.lineCap = g.lineJoin = "round";
  g.beginPath();
  g.moveTo(118, 262);
  g.quadraticCurveTo(262, 232, 376, 122);
  g.stroke();
  g.beginPath();
  g.moveTo(318, 116);
  g.lineTo(384, 114);
  g.lineTo(382, 180);
  g.stroke();
  g.fillRect(122, 386, 264, 9);
  return new THREE.CanvasTexture(c);
}

export function invoiceFace(stamp = false) {
  const c = document.createElement("canvas");
  c.width = 192;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fbf8f1";
  g.fillRect(0, 0, 192, 256);
  g.fillStyle = "#0b1e45";
  g.font = "700 25px Georgia, serif";
  g.fillText("INVOICE", 20, 44);
  g.fillStyle = "#a87a2a";
  g.fillRect(20, 58, 38, 4);
  g.fillStyle = "#b9b4a6";
  [88, 110, 132, 154].forEach((y, i) => {
    g.fillRect(20, y, 84 - (i % 2) * 18, 7);
    g.fillRect(138, y, 34, 7);
  });
  g.fillStyle = "#0b1e45";
  g.fillRect(20, 184, 152, 2);
  g.fillRect(20, 206, 52, 11);
  g.fillStyle = "#a87a2a";
  g.fillRect(112, 204, 60, 15);
  if (stamp) {
    g.translate(100, 132);
    g.rotate(-0.42);
    g.strokeStyle = g.fillStyle = "#b4472f";
    g.lineWidth = 6;
    g.strokeRect(-76, -25, 152, 50);
    g.font = "700 33px Arial, sans-serif";
    g.textAlign = "center";
    g.fillText("UNPAID", 0, 12);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.35, "rgba(255,255,255,0.38)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** A four-pointed glint. */
export function starTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  for (const [w, h] of [
    [62, 3],
    [3, 62],
    [11, 11],
  ]) {
    g.save();
    g.translate(64, 64);
    g.scale(w, h);
    const r = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  }
  return new THREE.CanvasTexture(c);
}

/** A small photographic studio for the metal to reflect. */
export function studio(renderer: THREE.WebGLRenderer) {
  const room = new THREE.Scene();
  room.background = new THREE.Color("#4a4238");
  const box = new THREE.BoxGeometry();
  const light = (
    color: string,
    power: number,
    p: [number, number, number],
    s: [number, number, number],
  ) => {
    const m = new THREE.Mesh(
      box,
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(power),
      }),
    );
    m.position.set(...p);
    m.scale.set(...s);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  light("#fff1d6", 4.2, [0, 9, 1], [13, 11, 0.1]);
  light("#ffedcc", 3.4, [1, 1, 12], [15, 9, 0.1]);
  light("#fff0d0", 9, [-9, 3, 5], [2.4, 8, 0.1]);
  light("#fff8ea", 14, [8, 4, 7], [1.1, 9, 0.1]);
  // Low and behind: this is what the tops of the stacks reflect.
  light("#f5c877", 0.62, [0, 4, -12], [22, 7, 0.1]);
  light("#5f83d8", 4, [9, 1, -6], [5, 7, 0.1]);
  light("#d9b070", 1.6, [0, -7, 4], [12, 5, 0.1]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(room, 0.025);
  pmrem.dispose();
  room.traverse((o) => {
    if (o instanceof THREE.Mesh) (o.material as THREE.Material).dispose();
  });
  box.dispose();
  return target;
}

/* ------------------------------------------------------------------ */
/* One renderer for every scene below the opening                      */
/* ------------------------------------------------------------------ */

export type Frame = {
  /** Seconds this scene has been on screen. */
  clock: number;
  dt: number;
  /** Pointer over the page, -1 to 1, eased. */
  px: number;
  py: number;
};

export type Tools = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Remember something that has to be released with the scene. */
  keep: <T extends { dispose: () => void }>(x: T) => T;
  gold: THREE.MeshStandardMaterial;
  red: THREE.MeshStandardMaterial;
  navy: THREE.MeshStandardMaterial;
  coin: THREE.BufferGeometry;
  glow: THREE.Texture;
  /** Reduced motion: the first frame drawn is the only one. */
  still: boolean;
  canvas: HTMLCanvasElement;
};

export type Act = {
  frame: (f: Frame) => void;
  /** Called when the canvas changes shape, before the next frame. */
  shape?: (aspect: number) => void;
};

export type Mounted = {
  /** Settles once the scene can be drawn without holding up the page. */
  ready: Promise<void>;
  redraw: () => void;
  dispose: () => void;
};

type Entry = {
  canvas: HTMLCanvasElement;
  pen: CanvasRenderingContext2D;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  act: Act;
  junk: { dispose: () => void }[];
  w: number;
  h: number;
  clock: number;
  visible: boolean;
  ready: boolean;
  still: boolean;
  onLost: () => void;
};

type Studio = {
  add: (
    canvas: HTMLCanvasElement,
    still: boolean,
    build: (t: Tools) => Act,
    onLost: () => void,
  ) => Mounted;
};

let shared: Studio | null | undefined;

/** Null when this device has no usable graphics card. */
export function sharedStudio(): Studio | null {
  if (shared === undefined) shared = openStudio();
  return shared;
}

function openStudio(): Studio | null {
  const surface = document.createElement("canvas");
  const context = surface.getContext("webgl2", {
    alpha: true,
    antialias: true,
    powerPreference: "high-performance",
    failIfMajorPerformanceCaveat: true,
  });
  if (!context) return null;

  const renderer = new THREE.WebGLRenderer({
    canvas: surface,
    context,
    alpha: true,
  });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(1);
  renderer.setScissorTest(true);
  // Reading back shader logs makes the page wait for the graphics card.
  renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
  const env = studio(renderer);
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  let ratio = Math.min(window.devicePixelRatio || 1, coarse ? 1.75 : 1.5);

  // Shared by every scene, and kept for as long as the page is open.
  const gold = new THREE.MeshStandardMaterial({
    color: "#f0c264",
    metalness: 1,
    roughness: 0.27,
  });
  const red = new THREE.MeshStandardMaterial({
    color: "#d9573c",
    metalness: 0.7,
    roughness: 0.32,
    emissive: "#7a1d0c",
    emissiveIntensity: 0.6,
  });
  const navy = new THREE.MeshStandardMaterial({
    color: "#1c3160",
    metalness: 0.55,
    roughness: 0.34,
  });
  const coin = coinGeometry(coarse ? 32 : 44);
  const glow = glowTexture();

  const entries = new Set<Entry>();
  let queue: Promise<void> = Promise.resolve();
  let raf = 0;
  let last = 0;
  // Sized for the largest scene now, while the graphics card has little to do.
  let bufW = coarse ? 700 : 960;
  let bufH = 760;
  renderer.setSize(bufW, bufH, false);
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  const gaps: number[] = [];

  function paint(s: Entry, dt: number) {
    if (!s.w || !s.h) return;
    const w = Math.round(s.w * ratio);
    const h = Math.round(s.h * ratio);
    if (s.canvas.width !== w || s.canvas.height !== h) {
      s.canvas.width = w;
      s.canvas.height = h;
    }
    // The buffer only ever grows; resizing it per scene would be slow.
    if (w > bufW || h > bufH) {
      bufW = Math.max(bufW, w);
      bufH = Math.max(bufH, h);
      renderer.setSize(bufW, bufH, false);
    }
    s.clock += dt;
    s.act.frame({ clock: s.clock, dt, px: pointer.x, py: pointer.y });
    renderer.setViewport(0, 0, w, h);
    renderer.setScissor(0, 0, w, h);
    renderer.render(s.scene, s.camera);
    s.pen.clearRect(0, 0, w, h);
    s.pen.drawImage(surface, 0, bufH - h, w, h, 0, 0, w, h);
  }

  function loop(now: number) {
    raf = 0;
    const gap = last ? now - last : 16;
    last = now;
    const dt = Math.min(gap, 50) / 1000;
    pointer.x += (pointer.tx - pointer.x) * 0.06;
    pointer.y += (pointer.ty - pointer.y) * 0.06;
    let drew = false;
    for (const s of entries) {
      if (!s.visible || s.still || !s.ready) continue;
      paint(s, dt);
      drew = true;
    }
    if (!drew) return;
    // A device that cannot keep up gets fewer pixels, not fewer frames.
    gaps.push(gap);
    if (gaps.length === 40) {
      const typical = gaps.sort((a, b) => a - b)[20];
      gaps.length = 0;
      if (typical > 26 && ratio > 0.8) ratio = Math.max(0.8, ratio * 0.75);
    }
    run();
  }
  function run() {
    if (raf || document.hidden) return;
    raf = requestAnimationFrame(loop);
  }
  function wake() {
    if (!raf) last = 0;
    run();
  }

  const size = new ResizeObserver((list) => {
    for (const { target, contentRect } of list)
      for (const s of entries)
        if (s.canvas === target) {
          s.w = contentRect.width;
          s.h = contentRect.height;
          if (!s.w || !s.h) continue;
          s.camera.aspect = s.w / s.h;
          s.act.shape?.(s.camera.aspect);
          s.camera.updateProjectionMatrix();
          if (s.still && s.ready) paint(s, 0);
        }
    wake();
  });
  const seen = new IntersectionObserver((list) => {
    for (const { target, isIntersecting } of list)
      for (const s of entries) if (s.canvas === target) s.visible = isIntersecting;
    wake();
  });
  window.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType === "touch") return;
      pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
    },
    { passive: true },
  );
  document.addEventListener("visibilitychange", wake);
  surface.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    shared = null;
    for (const s of [...entries]) s.onLost();
    entries.clear();
  });

  return {
    add(canvas, still, build, onLost) {
      const scene = new THREE.Scene();
      scene.environment = env.texture;
      const key = new THREE.DirectionalLight("#fff0d2", 1.7);
      key.position.set(4, 8, 7);
      scene.add(key);
      const junk: Entry["junk"] = [];
      const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 80);
      const act = build({
        scene,
        camera,
        keep: (x) => {
          junk.push(x);
          return x;
        },
        gold,
        red,
        navy,
        coin,
        glow,
        still,
        canvas,
      });
      const entry: Entry = {
        canvas,
        pen: canvas.getContext("2d")!,
        scene,
        camera,
        act,
        junk,
        w: 0,
        h: 0,
        // Still scenes are drawn once, long after everything has settled.
        clock: still ? 999 : 0,
        visible: false,
        ready: false,
        still,
        onLost,
      };
      entries.add(entry);
      size.observe(canvas);
      seen.observe(canvas);

      // Shaders are built in the background and pictures sent one per frame:
      // done all at once, a new scene froze the page for up to a second.
      const prepare = async () => {
        if (!entries.has(entry)) return;
        await renderer.compileAsync(scene, camera);
        const maps = new Set<THREE.Texture>();
        scene.traverse((o) => {
          const material = (o as THREE.Mesh).material as
            | THREE.MeshStandardMaterial
            | undefined;
          if (material?.map) maps.add(material.map);
          if (material?.bumpMap) maps.add(material.bumpMap);
        });
        for (const map of maps) {
          await new Promise((next) => window.setTimeout(next, 24));
          if (!entries.has(entry)) return;
          renderer.initTexture(map);
        }
        entry.ready = true;
        if (still) paint(entry, 0);
        wake();
      };

      return {
        // One scene at a time, even when four come into view together.
        ready: (queue = queue.catch(() => {}).then(prepare)),
        redraw() {
          if (!entry.ready) return;
          if (still) paint(entry, 0);
          else wake();
        },
        dispose() {
          entries.delete(entry);
          size.unobserve(canvas);
          seen.unobserve(canvas);
          junk.forEach((x) => x.dispose());
        },
      };
    },
  };
}

/** A soft pool of light. */
export function glowSprite(t: Tools, color: string, w: number, h: number, opacity = 0.5) {
  const s = new THREE.Sprite(
    t.keep(
      new THREE.SpriteMaterial({
        map: t.glow,
        color,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity,
      }),
    ),
  );
  s.scale.set(w, h, 1);
  t.scene.add(s);
  return s;
}

/** Repeatable scatter: scenes look handled but never change shape. */
export function scatter(seed: number) {
  let n = seed;
  return () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
}

/** Move the camera back until a box of this size fits the canvas. */
export function fit(
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
  aspect: number,
) {
  const half = Math.tan((camera.fov * Math.PI) / 360);
  return Math.max(height / 2 / half, width / 2 / (half * aspect));
}
