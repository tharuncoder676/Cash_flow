import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { DEFAULTS, runForecast } from "@/lib/forecast";
import {
  RADIUS,
  STEP,
  clamp,
  coinFace,
  fit,
  glowSprite,
  inOut,
  invoiceFace,
  type Act,
  type Tools,
} from "@/lib/threeKit";

/** One gold object for each outcome, small enough to sit in a card. */

function stack(t: Tools, parent: THREE.Object3D, n: number, x: number, z: number) {
  const mesh = new THREE.InstancedMesh(t.coin, t.gold, n);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < n; i++) {
    m.compose(
      new THREE.Vector3(x + Math.sin(i * 2.4) * 0.025, STEP / 2 + i * STEP, z),
      q.setFromAxisAngle(up, i * 1.9),
      new THREE.Vector3(1, 1, 1),
    );
    mesh.setMatrixAt(i, m);
  }
  mesh.frustumCulled = false;
  parent.add(mesh);
}

/** Read your own numbers: a glass passing over the accounts. */
function reading(t: Tools): (clock: number) => THREE.Object3D {
  const all = new THREE.Group();
  const paper = new THREE.Mesh(
    t.keep(new THREE.PlaneGeometry(1.75, 2.3)),
    t.keep(
      new THREE.MeshStandardMaterial({
        map: t.keep(invoiceFace()),
        roughness: 0.8,
        side: THREE.DoubleSide,
        envMapIntensity: 0.6,
      }),
    ),
  );
  paper.position.set(0, 1.12, -0.3);
  paper.rotation.set(-0.14, 0.1, 0.04);
  all.add(paper);
  stack(t, all, 5, -1.25, 0.25);
  stack(t, all, 9, 1.3, 0.1);
  const lens = new THREE.Group();
  const ring = new THREE.Mesh(t.keep(new THREE.TorusGeometry(0.6, 0.075, 16, 72)), t.gold);
  const pane = new THREE.Mesh(
    t.keep(new THREE.CircleGeometry(0.58, 48)),
    t.keep(
      new THREE.MeshStandardMaterial({
        color: "#bcd0ff",
        metalness: 0.9,
        roughness: 0.05,
        transparent: true,
        opacity: 0.26,
      }),
    ),
  );
  const handle = new THREE.Mesh(t.keep(new THREE.CapsuleGeometry(0.085, 0.78, 6, 16)), t.navy);
  handle.position.set(0.76, -0.76, 0);
  handle.rotation.z = Math.PI / 4;
  const collar = new THREE.Mesh(t.keep(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 24)), t.gold);
  collar.position.set(0.5, -0.5, 0);
  collar.rotation.z = Math.PI / 4;
  lens.add(ring, pane, handle, collar);
  all.add(lens);
  return (clock) => {
    lens.position.set(Math.sin(clock * 0.75) * 0.6 - 0.05, 1.3 + Math.sin(clock * 1.5) * 0.35, 0.62);
    lens.rotation.set(-0.1, Math.sin(clock * 0.75) * 0.35, 0);
    all.rotation.y = Math.sin(clock * 0.4) * 0.22;
    return all;
  };
}

/** Find where cash is trapped: a padlock that lets a coin go. */
function lock(t: Tools): (clock: number) => THREE.Object3D {
  const all = new THREE.Group();
  const body = new THREE.Mesh(t.keep(new RoundedBoxGeometry(1.75, 1.4, 0.62, 6, 0.16)), t.gold);
  body.position.y = 0.72;
  const plate = new THREE.Mesh(t.keep(new RoundedBoxGeometry(1.16, 0.84, 0.05, 4, 0.02)), t.navy);
  plate.position.set(0, 0.72, 0.31);
  const hole = new THREE.Mesh(t.keep(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 28)), t.gold);
  hole.rotation.x = Math.PI / 2;
  hole.position.set(0, 0.8, 0.34);
  const slot = new THREE.Mesh(t.keep(new THREE.BoxGeometry(0.09, 0.26, 0.05)), t.gold);
  slot.position.set(0, 0.62, 0.34);
  const bow = new THREE.CatmullRomCurve3(
    [
      [-0.55, -0.2],
      [-0.55, 0.32],
      [-0.4, 0.72],
      [0, 0.9],
      [0.4, 0.72],
      [0.55, 0.32],
      [0.55, 0],
    ].map(([x, y]) => new THREE.Vector3(x, y, 0)),
  );
  const steel = t.keep(new THREE.MeshStandardMaterial({ color: "#d9dfec", metalness: 1, roughness: 0.2 }));
  const shackle = new THREE.Group();
  const bar = new THREE.Mesh(t.keep(new THREE.TubeGeometry(bow, 60, 0.12, 16)), steel);
  bar.position.x = 0.55;
  shackle.add(bar);
  shackle.position.x = -0.55;
  const free = new THREE.Mesh(t.coin, t.gold);
  all.add(body, plate, hole, slot, shackle, free);
  return (clock) => {
    const c = (clock + 1.2) % 6;
    const open = inOut(clamp((c - 1) / 0.7)) - inOut(clamp((c - 5) / 0.7));
    shackle.position.y = 1.42 + open * 0.3;
    shackle.rotation.y = -open * 0.75;
    const go = clamp((c - 1.5) / 2.6);
    free.visible = go > 0 && go < 1;
    free.position.set(0.1 + go * 1.35, 1.5 + Math.sin(go * Math.PI * 0.8) * 1.05, 0.35);
    free.rotation.set(Math.PI / 2 + go * 5, go * 6, 0);
    free.scale.setScalar(0.92 * Math.min(1, go * 6, (1 - go) * 5));
    all.rotation.y = -0.3 + Math.sin(clock * 0.5) * 0.35;
    return all;
  };
}

/** Forecast 13 weeks ahead: the real model, week by week, on a turntable. */
function ring(t: Tools): (clock: number) => THREE.Object3D {
  const all = new THREE.Group();
  const disc = new THREE.Mesh(t.keep(new THREE.CylinderGeometry(1.72, 1.78, 0.12, 80)), t.navy);
  disc.position.y = -0.06;
  const trim = new THREE.Mesh(t.keep(new THREE.TorusGeometry(1.73, 0.02, 8, 90)), t.gold);
  trim.rotation.x = Math.PI / 2;
  all.add(disc, trim);
  const geo = t.keep(new RoundedBoxGeometry(0.36, 1, 0.36, 3, 0.04));
  geo.translate(0, 0.5, 0);
  const bars = runForecast({ ...DEFAULTS, collectionDays: 45 }).map((p, i) => {
    const mesh = new THREE.Mesh(geo, p.closing < 14_000 ? t.red : t.gold);
    const a = (i / 13) * Math.PI * 2;
    mesh.position.set(Math.cos(a) * 1.32, 0, Math.sin(a) * 1.32);
    mesh.rotation.y = -a;
    all.add(mesh);
    return { mesh, h: Math.max(0.18, (p.closing / 70_000) * 1.75), i };
  });
  return (clock) => {
    for (const b of bars) {
      const k = clamp((clock - 0.2 - b.i * 0.08) / 0.7);
      b.mesh.scale.y = Math.max(0.01, b.h * inOut(k)) * (1 + Math.sin(clock * 1.6 - b.i * 0.5) * 0.03);
    }
    all.rotation.y = clock * 0.3;
    return all;
  };
}

/** Run a weekly cash rhythm: a metronome with a coin for its weight. */
function metronome(t: Tools): (clock: number) => THREE.Object3D {
  const all = new THREE.Group();
  // Turned before it is squashed, so the sides stay square to the base.
  const tower = t.keep(new THREE.CylinderGeometry(0.42, 1.2, 2.3, 4, 1).toNonIndexed());
  tower.rotateY(Math.PI / 4);
  tower.computeVertexNormals();
  const body = new THREE.Mesh(tower, t.navy);
  body.scale.z = 0.72;
  body.position.y = 1.15;
  const base = new THREE.Mesh(t.keep(new RoundedBoxGeometry(2.05, 0.16, 1.6, 4, 0.05)), t.gold);
  base.position.y = 0;
  const point = t.keep(new THREE.ConeGeometry(0.44, 0.24, 4).toNonIndexed());
  point.rotateY(Math.PI / 4);
  point.computeVertexNormals();
  const cap = new THREE.Mesh(point, t.gold);
  cap.scale.z = 0.72;
  cap.position.y = 2.42;
  const arm = new THREE.Group();
  const rod = new THREE.Mesh(t.keep(new THREE.CylinderGeometry(0.03, 0.03, 2.5, 12)), t.gold);
  rod.position.y = 1.25;
  const weight = new THREE.Mesh(t.coin, t.gold);
  weight.rotation.x = Math.PI / 2;
  weight.scale.setScalar(0.78);
  weight.position.y = 1.72;
  const face = new THREE.Mesh(
    t.keep(new THREE.CircleGeometry(RADIUS * 0.6, 40)),
    t.keep(
      new THREE.MeshStandardMaterial({
        color: "#f2c66a",
        metalness: 1,
        roughness: 0.34,
        bumpMap: t.keep(coinFace()),
        bumpScale: 4,
      }),
    ),
  );
  face.position.set(0, 1.72, 0.052);
  arm.add(rod, weight, face);
  arm.position.set(0, 0.35, 0.78);
  arm.rotation.order = "ZXY";
  all.add(body, base, cap, arm);
  return (clock) => {
    arm.rotation.set(-0.16, 0, Math.sin(clock * 2.6) * 0.46);
    all.rotation.y = Math.sin(clock * 0.35) * 0.28;
    return all;
  };
}

const OBJECTS = [reading, lock, ring, metronome];

export default function outcome(t: Tools, index: number): Act {
  const turn = OBJECTS[index](t);
  t.scene.add(turn(0));
  const back = glowSprite(t, "#d4a24c", 4.6, 3.3, 0.3);
  back.position.set(0, 1.1, -1.6);
  let distance = 8;
  return {
    shape(aspect) {
      distance = fit(t.camera, 3.9, 3, aspect) + 1.4;
    },
    frame(f) {
      turn(t.still ? 2 : f.clock);
      const pitch = index === 2 ? 0.5 : 0.2;
      t.camera.position.set(
        f.px * 0.5,
        1.22 + Math.sin(pitch) * distance,
        Math.cos(pitch) * distance,
      );
      t.camera.lookAt(0, index === 2 ? 0.62 : 1.22, 0);
    },
  };
}
