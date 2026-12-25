import * as THREE from "three";
import { DEFAULTS, WEEKS, runForecast } from "@/lib/forecast";

/**
 * The opening scene: a thirteen-week cash forecast you could pick up.
 *
 * Cash is gold coins, one stack for each week. Profit is paper, floating above
 * it, because that is all it is until somebody pays. The stacks stand on a
 * sheet of glass at zero; a week that is overdrawn hangs beneath it in red.
 * Every height comes from the same model as the calculator further down the
 * page, so the sculpture is a chart and not an illustration of one.
 *
 * Loaded on demand and drawn behind live HTML. The page never waits for it.
 */

/** What one coin stands for. */
export const COIN_VALUE = 4_000;

const COIN_H = 0.124;
const STEP = 0.131;
const RADIUS = 0.48;
const GAP = 1.2;
const TURN = -0.56;
const MAX_GOLD = 22;
const MAX_RED = 10;
/** Paper floats a little clear of the coins it is being compared with. */
const PAPER_LIFT = 0.42;

/** Seconds: the first coin turns, then drops, then the rest follow it. */
const LEAD_HOLD = 1.35;
const LEAD_LAND = 2.0;
export const INTRO_SECONDS = 4.4;

type Coin = {
  week: number;
  slot: number;
  red: boolean;
  on: boolean;
  start: number;
  moving: boolean;
  x: number;
  z: number;
  spin: number;
  shade: number;
};

export type SceneLabels = {
  profit: HTMLElement;
  cash: HTMLElement;
  first: HTMLElement;
  low: HTMLElement;
  last: HTMLElement;
  tip: HTMLElement;
};

export type CashScene = {
  setDays: (days: number) => void;
  dispose: () => void;
};

const clamp = (v: number, a = 0, b = 1) => Math.min(Math.max(v, a), b);
const outCubic = (t: number) => 1 - (1 - t) ** 3;
const inOut = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

/** Whole coins, but never none: a week in credit shows one, so does a debt. */
const coinsFor = (value: number) => {
  const n = Math.max(1, Math.round(Math.abs(value) / COIN_VALUE));
  return value < 0
    ? { gold: 0, red: Math.min(n, MAX_RED) }
    : { gold: Math.min(n, MAX_GOLD), red: 0 };
};

const weekX = (index: number) => (index - (WEEKS - 1) / 2) * GAP;

function coinGeometry(segments: number, milling = 0.009) {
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
function coinFace() {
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

function invoiceFace() {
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
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function glowTexture() {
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

/** A small photographic studio for the metal to reflect. */
function studio(renderer: THREE.WebGLRenderer) {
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

/** Returns null when this device should be shown the still picture instead. */
export function createCashScene({
  canvas,
  hero,
  stage,
  labels,
  days: firstDays,
  still,
  onLost,
}: {
  canvas: HTMLCanvasElement;
  hero: HTMLElement;
  /** The empty box in the layout the forecast has to fit inside. */
  stage: HTMLElement;
  labels: SceneLabels;
  days: number;
  /** Reduced motion: draw the finished forecast and never move it. */
  still: boolean;
  onLost: () => void;
}): CashScene | null {
  // No graphics card means a slideshow, so ask before building anything.
  const context = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    powerPreference: "high-performance",
    failIfMajorPerformanceCaveat: true,
  });
  if (!context) return null;

  const renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  let ratio = Math.min(window.devicePixelRatio || 1, coarse ? 1.75 : 1.5);

  const scene = new THREE.Scene();
  const env = studio(renderer);
  scene.environment = env.texture;
  const key = new THREE.DirectionalLight("#fff0d2", 1.6);
  key.position.set(4, 8, 7);
  scene.add(key);

  const world = new THREE.Group();
  world.rotation.y = TURN;
  scene.add(world);

  const junk: { dispose: () => void }[] = [env];
  const keep = <T extends { dispose: () => void }>(x: T) => {
    junk.push(x);
    return x;
  };

  /* ---- Coins ------------------------------------------------------- */

  const coinGeo = keep(coinGeometry(coarse ? 32 : 40));
  const goldMat = keep(
    new THREE.MeshStandardMaterial({
      color: "#f0c264",
      metalness: 1,
      roughness: 0.3,
    }),
  );
  const redMat = keep(
    new THREE.MeshStandardMaterial({
      color: "#d9573c",
      metalness: 0.7,
      roughness: 0.32,
      emissive: "#7a1d0c",
      emissiveIntensity: 0.75,
    }),
  );
  const gold = new THREE.InstancedMesh(coinGeo, goldMat, WEEKS * MAX_GOLD);
  const red = new THREE.InstancedMesh(coinGeo, redMat, WEEKS * MAX_RED);
  gold.frustumCulled = red.frustumCulled = false;
  world.add(gold, red);

  // Repeatable scatter, so the stacks look handled but never change shape.
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const coins: Coin[] = [];
  const tint = new THREE.Color();
  for (const isRed of [false, true]) {
    const per = isRed ? MAX_RED : MAX_GOLD;
    for (let i = 0; i < WEEKS * per; i++) {
      coins.push({
        week: Math.floor(i / per),
        slot: i % per,
        red: isRed,
        on: false,
        start: -99,
        moving: false,
        x: (random() - 0.5) * 0.05,
        z: (random() - 0.5) * 0.05,
        spin: random() * 6.28,
        shade: 0.88 + random() * 0.14,
      });
    }
  }

  /* ---- The glass at zero -------------------------------------------- */

  const boxGeo = keep(new THREE.BoxGeometry());
  const length = GAP * (WEEKS - 1) + 1.5;
  const glass = new THREE.Mesh(
    boxGeo,
    keep(
      new THREE.MeshStandardMaterial({
        color: "#3a5aa6",
        metalness: 0.35,
        roughness: 0.12,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
      }),
    ),
  );
  glass.scale.set(length, 0.05, 1.5);
  glass.position.y = -0.03;
  world.add(glass);
  const edgeMat = keep(new THREE.MeshBasicMaterial({ color: "#e8bc6c" }));
  for (const z of [0.75, -0.75]) {
    const edge = new THREE.Mesh(boxGeo, edgeMat);
    edge.scale.set(length, 0.02, 0.02);
    edge.position.set(0, -0.03, z);
    world.add(edge);
  }

  /* ---- Profit, on paper --------------------------------------------- */

  const paperMat = keep(
    new THREE.MeshStandardMaterial({
      map: keep(invoiceFace()),
      metalness: 0,
      roughness: 0.75,
      envMapIntensity: 0.55,
      side: THREE.DoubleSide,
    }),
  );
  const paperGeo = keep(new THREE.PlaneGeometry(0.66, 0.88, 6, 1));
  {
    // A slight curl, so each sheet catches the light differently.
    const p = paperGeo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getX(i) ** 2 * 0.55);
    paperGeo.computeVertexNormals();
  }
  const papers = new THREE.InstancedMesh(paperGeo, paperMat, WEEKS);
  papers.frustumCulled = false;
  world.add(papers);

  const forecastAt = (days: number) =>
    runForecast({ ...DEFAULTS, collectionDays: days });
  // Profit does not depend on when anybody pays, which is the whole lesson.
  const paperY = forecastAt(DEFAULTS.collectionDays).map(
    (p) => (p.earned / COIN_VALUE) * STEP + PAPER_LIFT,
  );
  const thread = new THREE.Mesh(
    keep(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(
          paperY.map((y, i) => new THREE.Vector3(weekX(i), y, -0.06)),
        ),
        90,
        0.016,
        6,
      ),
    ),
    keep(
      new THREE.MeshBasicMaterial({
        color: "#fbf8f1",
        transparent: true,
        opacity: 0.6,
      }),
    ),
  );
  world.add(thread);
  const threadCount = thread.geometry.index!.count;

  /* ---- Light in the air --------------------------------------------- */

  const glowMap = keep(glowTexture());
  const glow = (color: string, w: number, h: number) => {
    const s = new THREE.Sprite(
      keep(
        new THREE.SpriteMaterial({
          map: glowMap,
          color,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          opacity: 0,
        }),
      ),
    );
    s.scale.set(w, h, 1);
    world.add(s);
    return s;
  };
  const alarm = glow("#c2452b", 7, 4.5);
  alarm.position.set(4, -0.3, -1.6);

  const DUST = coarse ? 50 : 110;
  const dustAt = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) {
    dustAt[i * 3] = (random() - 0.5) * 17;
    dustAt[i * 3 + 1] = random() * 8 - 1.5;
    dustAt[i * 3 + 2] = (random() - 0.5) * 7;
  }
  const dustGeo = keep(new THREE.BufferGeometry());
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustAt, 3));
  const dust = new THREE.Points(
    dustGeo,
    keep(
      new THREE.PointsMaterial({
        map: glowMap,
        color: "#e8bc6c",
        size: 0.075,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    ),
  );
  dust.frustumCulled = false;
  world.add(dust);

  /* ---- The first coin ------------------------------------------------ */

  const lead = new THREE.Group();
  const leadGeo = keep(coinGeometry(180, 0.007));
  lead.add(new THREE.Mesh(leadGeo, goldMat));
  const faceMat = keep(
    new THREE.MeshStandardMaterial({
      color: "#f2c66a",
      metalness: 1,
      roughness: 0.32,
      bumpMap: keep(coinFace()),
      bumpScale: 5,
      emissive: "#6b4a12",
      emissiveIntensity: 0.35,
    }),
  );
  const faceGeo = keep(new THREE.CircleGeometry(RADIUS * 0.8, 72));
  for (const side of [1, -1]) {
    const face = new THREE.Mesh(faceGeo, faceMat);
    // Struck so that both sides read the right way up as it turns.
    face.rotation.set((-Math.PI / 2) * side, 0, side > 0 ? 0 : Math.PI);
    face.position.y = (COIN_H / 2 - 0.013) * side;
    lead.add(face);
  }
  scene.add(lead);

  /* ---- Camera: fit the forecast to the box the layout leaves it ------ */

  const camera = new THREE.PerspectiveCamera(27, 1, 0.1, 120);
  const centre = new THREE.Vector3(0, 1.55, 0);
  const aim = new THREE.Vector3(0, 0.25, 1).normalize();
  let distance = 20;
  let W = 1;
  let H = 1;
  /** Middle and height of the stage, in pixels from the hero's corner. */
  const middle = { x: 0, y: 0, h: 1 };

  const topRight = paperY[WEEKS - 1] + 0.5;
  const extent = [
    [weekX(0) - 0.6, -0.5],
    [weekX(0) - 0.6, paperY[0] + 0.5],
    [weekX(WEEKS - 1) + 0.6, topRight],
    [weekX(WEEKS - 1) + 0.6, -MAX_RED * STEP - 0.35],
  ].map(([x, y]) =>
    new THREE.Vector3(x, y, 0.4).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      TURN,
    ),
  );

  const v = new THREE.Vector3();
  function layout() {
    const h = hero.getBoundingClientRect();
    const s = stage.getBoundingClientRect();
    W = Math.max(1, Math.round(h.width));
    H = Math.max(1, Math.round(h.height));
    renderer.setPixelRatio(ratio);
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.clearViewOffset();
    let box = { x0: 0, x1: 0, y0: 0, y1: 0 };
    for (let pass = 0; pass < 9; pass++) {
      camera.position.copy(aim).multiplyScalar(distance).add(centre);
      camera.lookAt(centre);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      box = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
      for (const p of extent) {
        v.copy(p).project(camera);
        const x = ((v.x + 1) / 2) * W;
        const y = ((1 - v.y) / 2) * H;
        box.x0 = Math.min(box.x0, x);
        box.x1 = Math.max(box.x1, x);
        box.y0 = Math.min(box.y0, y);
        box.y1 = Math.max(box.y1, y);
      }
      distance *= Math.max(
        (box.x1 - box.x0) / s.width,
        (box.y1 - box.y0) / s.height,
      );
    }
    middle.x = s.left - h.left + s.width / 2;
    middle.y = s.top - h.top + s.height / 2;
    middle.h = s.height;
    camera.setViewOffset(
      W,
      H,
      (box.x0 + box.x1) / 2 - middle.x,
      (box.y0 + box.y1) / 2 - middle.y,
      W,
      H,
    );
  }

  /* ---- State --------------------------------------------------------- */

  let clock = still ? 99 : 0;
  let targets = forecastAt(firstDays);
  let hover = -1;
  let alarmLevel = 0;
  let coinsDirty = true;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  const DROP = 0.62;
  const LEAVE = 0.34;

  function assign(intro: boolean) {
    for (const c of coins) {
      const n = coinsFor(targets[c.week].closing);
      const count = c.red ? n.red : n.gold;
      const on = c.slot < count;
      if (on === c.on) continue;
      c.on = on;
      c.moving = true;
      if (still) {
        c.start = -99;
      } else if (intro) {
        c.start = c.red
          ? LEAD_LAND + 1.55 + c.week * 0.03 + c.slot * 0.05
          : LEAD_LAND + c.week * 0.085 + c.slot * 0.055;
      } else if (on) {
        c.start = clock + 0.12 + c.week * 0.028 + c.slot * 0.03;
      } else {
        c.start =
          clock +
          c.week * 0.018 +
          ((c.red ? MAX_RED : MAX_GOLD) - c.slot) * 0.008;
      }
    }
    coinsDirty = true;
  }

  let coinsBusy = true;
  function moveCoins() {
    if (!coinsBusy && !coinsDirty) return;
    coinsBusy = false;
    let g = 0;
    let r = 0;
    for (const c of coins) {
      const t = clock - c.start;
      const home = c.red
        ? -0.06 - STEP / 2 - c.slot * STEP
        : STEP / 2 + c.slot * STEP;
      let y = home;
      let size = 1;
      let tilt = 0;
      if (c.on) {
        const p = clamp(t / DROP);
        if (c.red) {
          // A debt grows downward out of the glass.
          size = outCubic(p);
          y = home * outCubic(p);
        } else if (p < 0.78) {
          const fall = p / 0.78;
          y = home + 4.6 * (1 - fall * fall);
          size = t <= 0 ? 0 : clamp(fall * 5);
          tilt = (1 - fall) * 0.45;
        } else {
          const b = (p - 0.78) / 0.22;
          y = home + 0.3 * b * (1 - b);
        }
        c.moving = p < 1;
      } else if (!c.moving) {
        continue;
      } else {
        const p = clamp(t / LEAVE);
        size = 1 - p;
        y = home + (c.red ? 0 : p * 0.5);
        c.moving = p < 1;
      }
      coinsBusy ||= c.moving;
      // The first coin is the big one; its stand-in appears as it lands.
      if (!c.red && c.week === 0 && c.slot === 0 && clock < LEAD_LAND) size = 0;
      // Only coins that can be seen are sent to the graphics card.
      if (size <= 0) continue;
      const lift = hover === c.week && c.on ? 1.05 : 1;
      e.set(tilt, c.spin, tilt * 0.6);
      m.compose(
        pos.set(weekX(c.week) + c.x, y, c.z),
        q.setFromEuler(e),
        scl.set(size * lift, size, size * lift),
      );
      const mesh = c.red ? red : gold;
      const index = c.red ? r++ : g++;
      mesh.setMatrixAt(index, m);
      mesh.setColorAt(index, tint.setScalar(c.shade));
    }
    gold.count = g;
    red.count = r;
    for (const mesh of [gold, red]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    coinsDirty = false;
  }

  function movePapers() {
    for (let i = 0; i < WEEKS; i++) {
      const p = outCubic(clamp((clock - 2.1 - i * 0.12) / 0.9));
      const sway = still ? 0 : Math.sin(clock * 0.9 + i * 0.7);
      e.set(-0.12 + sway * 0.05, 0.5 + sway * 0.09, 0.05 * Math.sin(i * 2.3));
      m.compose(
        pos.set(weekX(i), paperY[i] - (1 - p) * 1.2 + sway * 0.045, 0),
        q.setFromEuler(e),
        scl.setScalar(Math.max(p, 0.0001)),
      );
      papers.setMatrixAt(i, m);
    }
    papers.instanceMatrix.needsUpdate = true;
    const drawn = clamp((clock - 2.3) / 1.9);
    thread.geometry.setDrawRange(0, Math.floor((threadCount * drawn) / 3) * 3);
  }

  const leadFrom = new THREE.Vector3();
  const leadTo = new THREE.Vector3();
  function moveLead() {
    lead.visible = clock < LEAD_LAND;
    if (!lead.visible) return;
    const arrive = outCubic(clamp(clock / 0.9));
    const fall = clamp((clock - LEAD_HOLD) / (LEAD_LAND - LEAD_HOLD));
    // In front of the stage on screen, wherever the layout has put that.
    const near = distance * 0.42;
    leadFrom
      .set((middle.x / W) * 2 - 1, 1 - (middle.y / H) * 2, 0.5)
      .unproject(camera)
      .sub(camera.position)
      .normalize()
      .multiplyScalar(near)
      .add(camera.position);
    leadTo.set(weekX(0), STEP / 2, 0).applyAxisAngle(camera.up, TURN);
    const drop = fall * fall;
    lead.position.lerpVectors(leadFrom, leadTo, drop);
    lead.position.y += Math.sin(fall * Math.PI) * 0.7;
    // Sized against the view, so it fills the same share of any screen.
    const pixel = (2 * near * Math.tan((camera.fov * Math.PI) / 360)) / H;
    const big = (Math.min(middle.h * 0.53, W * 0.31) * pixel) / RADIUS;
    lead.scale.setScalar(
      THREE.MathUtils.lerp(big * (0.5 + 0.5 * arrive), 1, inOut(fall)),
    );
    const spin = (1 - outCubic(clamp(clock / 1.7))) * 9.4 + 0.3;
    lead.rotation.set(
      THREE.MathUtils.lerp(Math.PI / 2, 0, inOut(fall)),
      camera.rotation.y + spin * (1 - drop),
      0,
      "YXZ",
    );
  }

  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  let scrolled = 0;
  function moveCamera() {
    pointer.x += (pointer.tx - pointer.x) * 0.055;
    pointer.y += (pointer.ty - pointer.y) * 0.055;
    const intro = 1 - inOut(clamp((clock - 1.1) / 2.9));
    const yaw = pointer.x * 0.085 - intro * 0.5;
    const pitch =
      Math.asin(aim.y) - pointer.y * 0.045 + intro * 0.12 + scrolled * 0.3;
    const d = distance * (1 - intro * 0.12 + scrolled * 0.12);
    camera.position
      .set(
        Math.sin(yaw) * Math.cos(pitch),
        Math.sin(pitch),
        Math.cos(yaw) * Math.cos(pitch),
      )
      .multiplyScalar(d)
      .add(centre);
    camera.lookAt(centre);
    camera.updateMatrixWorld();
  }

  /* ---- Labels are real text, pinned to points in the scene ----------- */

  const widths = new Map<HTMLElement, number>();
  function pin(
    el: HTMLElement,
    x: number,
    y: number,
    z: number,
    from: number,
    align = 0.5,
  ) {
    v.set(x, y, z).applyAxisAngle(camera.up, TURN).project(camera);
    const width = widths.get(el) ?? el.offsetWidth;
    widths.set(el, width);
    const left = clamp(
      ((v.x + 1) / 2) * W - width * align,
      8,
      Math.max(8, W - width - 8),
    );
    el.style.transform = `translate3d(${left.toFixed(1)}px, ${(((1 - v.y) / 2) * H).toFixed(1)}px, 0)`;
    el.style.opacity = String(clamp((clock - from) / 0.5));
  }

  function moveLabels() {
    const runsOut = targets.findIndex((p) => p.closing < 0);
    const low =
      runsOut >= 0
        ? runsOut
        : targets.reduce((a, p, i) => (p.closing < targets[a].closing ? i : a), 0);
    const under = (i: number) =>
      -coinsFor(targets[i].closing).red * STEP - 0.22;
    pin(labels.profit, weekX(5), paperY[5] + 1.25, 0, 3.4, 0.8);
    pin(labels.cash, weekX(3), -0.2, 0.8, 3.0);
    pin(labels.first, weekX(0), -0.2, 0.8, 2.6);
    pin(labels.low, weekX(low), under(low), 0.8, 3.6);
    pin(labels.last, weekX(WEEKS - 1), under(WEEKS - 1), 0.8, 3.6);
    if (hover >= 0) {
      const n = coinsFor(targets[hover].closing);
      pin(labels.tip, weekX(hover), n.gold * STEP + 0.62, 0, -9);
    } else labels.tip.style.opacity = "0";
  }

  /* ---- Loop ----------------------------------------------------------- */

  let raf = 0;
  let last = 0;
  let onScreen = true;
  let ready = still;
  let dead = false;
  let awakeUntil = 0;
  const slow: number[] = [];

  function draw() {
    moveCamera();
    moveCoins();
    movePapers();
    moveLead();
    const overdrawn = targets.some((p) => p.closing < 0);
    const goal = overdrawn && clock > 3.4 ? 1 : 0;
    alarmLevel += (goal - alarmLevel) * (still ? 1 : 0.05);
    alarm.material.opacity =
      alarmLevel * (0.42 + (still ? 0 : Math.sin(clock * 1.7) * 0.07));
    dust.rotation.y = still ? 0 : Math.sin(clock * 0.06) * 0.25;
    dust.position.y = still ? 0 : Math.sin(clock * 0.21) * 0.3;
    renderer.render(scene, camera);
    moveLabels();
  }

  function frame(now: number) {
    raf = 0;
    if (dead) return;
    const gap = last ? now - last : 16;
    const resting = clock > INTRO_SECONDS + 1 && now > awakeUntil;
    // Once everything has settled, half the frames look the same.
    if (resting && gap < 30) {
      raf = requestAnimationFrame(frame);
      return;
    }
    last = now;
    clock += Math.min(gap, 50) / 1000;
    draw();

    // A device that cannot keep up gets fewer pixels, not fewer frames.
    if (!resting && clock > 0.6 && slow.length < 200) {
      slow.push(gap);
      if (slow.length % 24 === 0 && ratio > 0.8) {
        const recent = slow.slice(-24).sort((a, b) => a - b)[12];
        if (recent > 26) {
          ratio = Math.max(0.8, ratio * 0.72);
          renderer.setPixelRatio(ratio);
          renderer.setSize(W, H, false);
        }
      }
    }
    // Phones stop altogether when nothing is happening, to spare the battery.
    if (coarse && resting && now > awakeUntil + 6000) return;
    run();
  }
  function run() {
    if (still || dead || raf || !ready || !onScreen || document.hidden) return;
    raf = requestAnimationFrame(frame);
  }
  function wake(ms = 1500) {
    awakeUntil = Math.max(awakeUntil, performance.now() + ms);
    if (!raf) last = 0;
    run();
  }

  /* ---- Input ---------------------------------------------------------- */

  const ray = new THREE.Raycaster();
  const spot = new THREE.Vector2();
  const hitMat = keep(new THREE.MeshBasicMaterial());
  const hits = targets.map((_, i) => {
    const h = new THREE.Mesh(boxGeo, hitMat);
    h.position.set(weekX(i), 0.9, 0);
    h.scale.set(0.95, 4, 0.95);
    h.visible = false; // never drawn; the raycaster is pointed at it directly
    h.userData.week = i;
    world.add(h);
    return h;
  });
  const money = new Intl.NumberFormat("en-US");

  function point(event: PointerEvent) {
    const b = canvas.getBoundingClientRect();
    const x = (event.clientX - b.left) / b.width;
    const y = (event.clientY - b.top) / b.height;
    if (event.pointerType !== "touch") {
      pointer.tx = clamp(x, 0, 1) * 2 - 1;
      pointer.ty = clamp(y, 0, 1) * 2 - 1;
    }
    let found = -1;
    // Not over the copy or the controls, which sit on top of the scene.
    const over = (event.target as Element | null)?.closest("[data-scene-over]");
    if (!over && clock > INTRO_SECONDS) {
      spot.set(x * 2 - 1, 1 - y * 2);
      ray.setFromCamera(spot, camera);
      found = ray.intersectObjects(hits)[0]?.object.userData.week ?? -1;
    }
    if (found !== hover) {
      hover = found;
      coinsDirty = true;
      if (hover >= 0) {
        const cash = Math.round(targets[hover].closing);
        labels.tip.textContent = `Week ${hover + 1}: ${cash < 0 ? "short by " : ""}USD ${money.format(Math.abs(cash))}`;
      }
      widths.delete(labels.tip);
      if (still) draw();
    }
    wake(900);
  }
  function leave() {
    pointer.tx = pointer.ty = 0;
    hover = -1;
    coinsDirty = true;
    wake();
  }
  function scroll() {
    scrolled = clamp(window.scrollY / Math.max(H, 1));
    if (onScreen) wake(400);
  }

  hero.addEventListener("pointermove", point, { passive: true });
  hero.addEventListener("pointerdown", point, { passive: true });
  hero.addEventListener("pointerleave", leave);
  if (!still) window.addEventListener("scroll", scroll, { passive: true });

  const resize = new ResizeObserver(() => {
    widths.clear();
    layout();
    if (ready) draw();
    wake();
  });
  const seen = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    if (onScreen) wake();
    else if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  });
  const visibility = () => {
    if (!document.hidden) wake();
  };
  const lost = (event: Event) => {
    event.preventDefault();
    dispose();
    onLost();
  };
  canvas.addEventListener("webglcontextlost", lost);
  document.addEventListener("visibilitychange", visibility);

  function dispose() {
    if (dead) return;
    dead = true;
    cancelAnimationFrame(raf);
    resize.disconnect();
    seen.disconnect();
    hero.removeEventListener("pointermove", point);
    hero.removeEventListener("pointerdown", point);
    hero.removeEventListener("pointerleave", leave);
    window.removeEventListener("scroll", scroll);
    document.removeEventListener("visibilitychange", visibility);
    canvas.removeEventListener("webglcontextlost", lost);
    gold.dispose();
    red.dispose();
    papers.dispose();
    junk.forEach((x) => x.dispose());
    renderer.dispose();
  }

  layout();
  assign(true);
  if (!still) scroll();
  if (still) draw();
  else
    void renderer.compileAsync(scene, camera).then(() => {
      // The clock starts once the first frame can be drawn without a stall.
      ready = true;
      if (!dead) run();
    });
  resize.observe(hero);
  resize.observe(stage);
  seen.observe(hero);

  return {
    setDays(days) {
      if (dead) return;
      targets = forecastAt(days);
      widths.clear();
      // Answering the question early skips what is left of the opening.
      if (clock < INTRO_SECONDS) {
        clock = INTRO_SECONDS;
        for (const c of coins) c.start = Math.min(c.start, clock - 9);
      }
      assign(false);
      if (still) {
        draw();
        draw();
      } else wake(2600);
    },
    dispose,
  };
}
