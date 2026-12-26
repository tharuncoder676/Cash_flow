import * as THREE from "three";
import {
  COIN_H,
  clamp,
  fit,
  glowSprite,
  invoiceFace,
  outCubic,
  scatter,
  type Act,
  type Tools,
} from "@/lib/threeKit";

/**
 * A glass jar with the business's cash in it.
 *
 * Coins drop in, coins are paid out over the rim, and when there is nothing
 * left the jar holds unpaid bills instead. How many coins are in it comes from
 * the forecast model, one week at a time.
 */

/** What one coin in the jar stands for. */
export const JAR_COIN = 1_000;
const MAX = 90;
const PER_LAYER = 7;
const LAYER = 0.152;
const INNER = 1.52;
const HEIGHT = 3.05;
const BILLS = 4;
/** Coins that pass through each week, so the jar is never idle. */
const PASSING = 3;

export type JarScene = { show: (cash: number) => void };

export default function jar(t: Tools): Act & JarScene {
  const { scene, camera, keep, gold, coin } = t;
  const world = new THREE.Group();
  scene.add(world);
  const random = scatter(11);

  /* Glass: a thin tint, a bright edge, and a reflection of the room. */
  const profile = [
    [0, 0.02],
    [INNER - 0.12, 0.02],
    [INNER, 0.1],
    [INNER + 0.07, 0.28],
    [INNER + 0.07, HEIGHT - 0.62],
    [INNER - 0.02, HEIGHT - 0.34],
    [INNER - 0.24, HEIGHT - 0.14],
    [INNER - 0.24, HEIGHT],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const curve = new THREE.SplineCurve(profile.slice(1));
  const glassGeo = keep(
    new THREE.LatheGeometry([profile[0], ...curve.getPoints(40)], 72),
  );
  const edge = keep(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        tint: { value: new THREE.Color("#a9c4ff") },
        power: { value: 1 },
      },
      vertexShader: `varying vec3 n; varying vec3 v;
        void main(){ vec4 p = modelViewMatrix * vec4(position,1.0);
        n = normalize(normalMatrix*normal); v = normalize(-p.xyz);
        gl_Position = projectionMatrix*p; }`,
      fragmentShader: `varying vec3 n; varying vec3 v; uniform vec3 tint; uniform float power;
        void main(){ float f = pow(1.0-abs(dot(normalize(n),normalize(v))),2.6);
        gl_FragColor = vec4(tint, clamp(f*0.62*power + 0.025, 0.0, 0.8)); }`,
    }),
  );
  const shine = keep(
    new THREE.MeshStandardMaterial({
      color: "#ffffff",
      metalness: 1,
      roughness: 0.06,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  for (const [i, material] of [shine, edge].entries()) {
    const mesh = new THREE.Mesh(glassGeo, material);
    mesh.renderOrder = 5 + i;
    world.add(mesh);
  }
  const rim = new THREE.Mesh(
    keep(new THREE.TorusGeometry(INNER - 0.24, 0.055, 14, 90)),
    gold,
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = HEIGHT;
  world.add(rim);
  const foot = new THREE.Mesh(
    keep(new THREE.CylinderGeometry(INNER + 0.42, INNER + 0.5, 0.16, 90)),
    t.navy,
  );
  foot.position.y = -0.1;
  world.add(foot);
  const band = new THREE.Mesh(
    keep(new THREE.TorusGeometry(INNER + 0.43, 0.022, 10, 100)),
    gold,
  );
  band.rotation.x = Math.PI / 2;
  band.position.y = -0.015;
  world.add(band);

  /* Coins, each with a place in the pile. */
  const places = Array.from({ length: MAX }, (_, i) => {
    const layer = Math.floor(i / PER_LAYER);
    const k = i % PER_LAYER;
    const turn = layer * 0.52 + random() * 0.2;
    const a = turn + (k * Math.PI) / 3;
    const r = k === 6 ? random() * 0.12 : 0.95 + random() * 0.04;
    return {
      x: Math.cos(a) * r,
      z: Math.sin(a) * r,
      y: 0.1 + COIN_H / 2 + layer * LAYER + random() * 0.05,
      spin: random() * 6,
      tx: (random() - 0.5) * 0.3,
      tz: (random() - 0.5) * 0.3,
      shade: 0.86 + random() * 0.18,
      in: false,
      at: -99,
    };
  });
  const pile = new THREE.InstancedMesh(coin, gold, MAX);
  pile.frustumCulled = false;
  world.add(pile);

  /* Coins on their way out over the rim. */
  const FLY = 100;
  const flyers = Array.from({ length: FLY }, () => ({
    at: -99,
    x: 0,
    y: 0,
    z: 0,
    side: 1,
    s: random(),
  }));
  const flying = new THREE.InstancedMesh(coin, gold, FLY);
  flying.frustumCulled = false;
  world.add(flying);
  let nextFlyer = 0;

  /* Unpaid bills, for when there is nothing left to pay them with. */
  const billMat = keep(
    new THREE.MeshStandardMaterial({
      map: keep(invoiceFace(true)),
      roughness: 0.8,
      side: THREE.DoubleSide,
    }),
  );
  const billGeo = keep(new THREE.PlaneGeometry(0.98, 1.3, 8, 1));
  {
    const p = billGeo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getX(i) ** 2 * 0.3);
    billGeo.computeVertexNormals();
  }
  const bills = Array.from({ length: BILLS }, (_, i) => {
    const mesh = new THREE.Mesh(billGeo, billMat);
    mesh.visible = false;
    world.add(mesh);
    return {
      mesh,
      at: -99,
      on: false,
      x: [-0.5, 0.52, 0.02, -0.1][i],
      z: [0.25, 0.1, 0.62, -0.5][i],
      ry: [0.35, -0.4, 0.04, 0.2][i],
      rz: [0.16, -0.2, 0.05, -0.1][i],
      y: [0.78, 0.8, 0.72, 0.95][i],
    };
  });

  const warm = glowSprite(t, "#d4a24c", 7.5, 6.5, 0.34);
  warm.position.set(0, 1.3, -2.4);
  const alarm = glowSprite(t, "#d1492b", 7.5, 6, 0);
  alarm.position.set(0, 0.9, -2.2);

  let clock = t.still ? 999 : 0;
  let count = 0;
  let empty = false;
  let alarmLevel = 0;
  let distance = 12;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const shade = new THREE.Color();

  function leave(i: number, delay: number) {
    const p = places[i];
    const f = flyers[nextFlyer++ % FLY];
    Object.assign(f, { at: clock + delay, x: p.x, y: p.y, z: p.z });
    f.side = nextFlyer % 2 ? 1 : -1;
  }

  function show(cash: number) {
    const next = cash > 0 ? clamp(Math.round(cash / JAR_COIN), 1, MAX) : 0;
    const was = count;
    count = next;
    empty = cash <= 0;
    // The week's bills are paid from the top of the pile, then money arrives.
    const churn = t.still || was === 0 ? 0 : Math.min(PASSING, was, next);
    const pace = was - next > 12 ? 0.022 : 0.05;
    let n = 0;
    for (let i = was - 1; i >= Math.min(next, was) - churn && i >= 0; i--)
      if (!t.still) leave(i, n++ * pace);
    for (let i = 0; i < MAX; i++) {
      const p = places[i];
      const wanted = i < next;
      if (wanted && (!p.in || i >= next - churn)) {
        const order = i - Math.max(0, Math.min(was, next) - churn);
        p.at = t.still
          ? -99
          : clock + (was === 0 ? 0 : 0.16) + Math.max(0, order) * 0.024;
      }
      p.in = wanted;
    }
    const shortBy = empty ? clamp(Math.ceil(-cash / 1500) + 1, 2, BILLS) : 0;
    bills.forEach((b, i) => {
      const on = i < shortBy;
      if (on && !b.on) b.at = t.still ? -99 : clock + 0.75 + i * 0.2;
      b.on = on;
    });
  }

  return {
    show,
    shape(aspect) {
      distance = fit(camera, 4.5, 4.9, aspect) + 1.4;
    },
    frame(f) {
      clock = f.clock;
      /* The pile */
      let n = 0;
      for (const p of places) {
        if (!p.in) continue;
        const k = clamp((clock - p.at) / 0.5);
        if (clock < p.at) continue;
        const fall = Math.min(k / 0.8, 1);
        const bounce = k > 0.8 ? Math.sin(((k - 0.8) / 0.2) * Math.PI) * 0.05 : 0;
        // Falls through the neck, then spreads to its place.
        const narrow = 0.35 + 0.65 * fall * fall;
        e.set(p.tx + (1 - fall) * 2.2, p.spin, p.tz + (1 - fall) * 1.1);
        m.compose(
          pos.set(
            p.x * narrow,
            p.y + (HEIGHT + 1.1 - p.y) * (1 - fall * fall) + bounce,
            p.z * narrow,
          ),
          q.setFromEuler(e),
          scl.setScalar(1),
        );
        pile.setMatrixAt(n, m);
        pile.setColorAt(n++, shade.setScalar(p.shade));
      }
      pile.count = n;
      pile.instanceMatrix.needsUpdate = true;
      if (pile.instanceColor) pile.instanceColor.needsUpdate = true;

      /* Going out */
      let g = 0;
      for (const c of flyers) {
        const k = (clock - c.at) / 0.95;
        if (k < 0 || k >= 1) continue;
        const up = outCubic(clamp(k / 0.5));
        const over = clamp((k - 0.32) / 0.68);
        const top = HEIGHT + 0.65 + c.s * 0.35;
        e.set(k * 7, c.s * 6, k * 4);
        m.compose(
          pos.set(
            c.x * (1 - 0.75 * up) + c.side * over * 2.5,
            c.y + (top - c.y) * up - over * over * 1.7,
            c.z * (1 - 0.75 * up) + over * 0.5,
          ),
          q.setFromEuler(e),
          scl.setScalar(1 - clamp((k - 0.72) / 0.28)),
        );
        flying.setMatrixAt(g++, m);
      }
      flying.count = g;
      flying.instanceMatrix.needsUpdate = true;

      /* Unpaid */
      for (const b of bills) {
        const k = outCubic(clamp((clock - b.at) / 0.9));
        b.mesh.visible = b.on && clock > b.at;
        if (!b.mesh.visible) continue;
        const sway = Math.sin(k * 7) * (1 - k);
        b.mesh.position.set(
          b.x * k + sway * 0.4,
          b.y + (HEIGHT + 1.2 - b.y) * (1 - k),
          b.z * k,
        );
        b.mesh.rotation.set(-0.16 + sway * 0.7, b.ry + sway, b.rz);
      }

      alarmLevel += ((empty ? 1 : 0) - alarmLevel) * (t.still ? 1 : 0.06);
      alarm.material.opacity =
        alarmLevel * (0.5 + (t.still ? 0 : Math.sin(clock * 2.2) * 0.1));
      warm.material.opacity = 0.36 * (1 - alarmLevel * 0.8);
      (edge.uniforms.tint.value as THREE.Color)
        .set("#a9c4ff")
        .lerp(shade.set("#ff9a7d"), alarmLevel * 0.75);

      const yaw = t.still ? 0.12 : Math.sin(clock * 0.24) * 0.1 + f.px * 0.22;
      world.rotation.y = yaw;
      const pitch = 0.27 + f.py * 0.05;
      camera.position.set(
        0,
        1.72 + Math.sin(pitch) * distance,
        Math.cos(pitch) * distance,
      );
      camera.lookAt(0, 1.72, 0);
    },
  };
}
