import * as THREE from "three";
import { STEP, clamp, fit, glowSprite, outCubic, scatter, type Act, type Tools } from "@/lib/threeKit";

/** The end of the page: coins fall into the rising stacks from the logo. */

const STACKS = [4, 7, 11, 16];

export default function closing(t: Tools): Act {
  const { scene, camera, keep, gold, coin } = t;
  const world = new THREE.Group();
  scene.add(world);
  const random = scatter(23);
  const total = STACKS.reduce((a, b) => a + b);
  const x = (s: number) => (s - 1.5) * 1.16;
  const coins = STACKS.flatMap((n, s) =>
    Array.from({ length: n }, (_, i) => ({
      s,
      i,
      at: 0.25 + i * 0.12 + s * 0.16 + random() * 0.05,
      dx: (random() - 0.5) * 0.05,
      dz: (random() - 0.5) * 0.05,
      spin: random() * 6,
    })),
  );
  const mesh = new THREE.InstancedMesh(coin, gold, total);
  mesh.frustumCulled = false;
  world.add(mesh);

  const plinth = new THREE.Mesh(keep(new THREE.BoxGeometry(5.3, 0.1, 1.6)), t.navy);
  plinth.position.y = -0.05;
  const lip = new THREE.Mesh(keep(new THREE.BoxGeometry(5.32, 0.02, 1.62)), gold);
  lip.position.y = -0.105;
  world.add(plinth, lip);

  /* The arrow climbs over them once they have landed. */
  const path = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-2.35, 0.95, 0.1),
    new THREE.Vector3(-1.1, 1.32, 0.1),
    new THREE.Vector3(0.35, 1.98, 0.1),
    new THREE.Vector3(1.95, 3.05, 0.1),
  ]);
  const line = new THREE.Mesh(keep(new THREE.TubeGeometry(path, 90, 0.05, 10)), gold);
  const head = new THREE.Mesh(keep(new THREE.ConeGeometry(0.17, 0.42, 28)), gold);
  world.add(line, head);
  const count = line.geometry.index!.count;
  const up = new THREE.Vector3(0, 1, 0);
  const pool = glowSprite(t, "#d4a24c", 6, 4, 0.34);
  pool.position.set(0.3, 1.4, -1.4);

  let distance = 10;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);

  return {
    shape(aspect) {
      distance = fit(camera, 5.7, 3.9, aspect) + 0.9;
    },
    frame(f) {
      let n = 0;
      for (const c of coins) {
        const k = clamp((f.clock - c.at) / 0.62);
        if (k <= 0) continue;
        const fall = Math.min(k / 0.82, 1);
        const hop = k > 0.82 ? Math.sin(((k - 0.82) / 0.18) * Math.PI) * 0.06 : 0;
        m.compose(
          pos.set(
            x(c.s) + c.dx,
            STEP / 2 + c.i * STEP + (1 - fall * fall) * 4.6 + hop,
            c.dz,
          ),
          q.setFromEuler(e.set((1 - fall) * 1.3, c.spin, (1 - fall) * 0.7)),
          one,
        );
        mesh.setMatrixAt(n++, m);
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;

      const d = outCubic(clamp((f.clock - 2.5) / 1.3));
      line.visible = head.visible = d > 0.01;
      line.geometry.setDrawRange(0, Math.floor((count * d) / 60) * 60);
      path.getPointAt(Math.max(d, 0.01), head.position);
      head.quaternion.setFromUnitVectors(up, path.getTangentAt(Math.max(d, 0.01)));

      world.rotation.y = -0.22 + f.px * 0.16 + (t.still ? 0 : Math.sin(f.clock * 0.3) * 0.05);
      const pitch = 0.2 + f.py * 0.04;
      camera.position.set(0, 1.5 + Math.sin(pitch) * distance, Math.cos(pitch) * distance);
      camera.lookAt(0, 1.5, 0);
    },
  };
}
