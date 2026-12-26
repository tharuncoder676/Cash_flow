import * as THREE from "three";
import { STEP, clamp, fit, inOut, scatter, type Act, type Tools } from "@/lib/threeKit";

/** A ledger on a desk. It turns a page for each week of the programme. */

export type BookPage = { label: string; title: string; date: string; time: string };
export type BookScene = { setTarget: (week: number) => void };

const W = 1.62;
const H = 2.2;
const SEG = 18;
/** Coins on the desk, against full size. */
const COIN = 0.52;

function fontOf(name: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const body = v || getComputedStyle(document.body).getPropertyValue(name).trim();
  return body || fallback;
}

function sheet(draw: (g: CanvasRenderingContext2D) => void, left: boolean) {
  const c = document.createElement("canvas");
  c.width = 518;
  c.height = 704;
  const g = c.getContext("2d")!;
  g.scale(0.8, 0.8);
  g.fillStyle = "#fbf7ec";
  g.fillRect(0, 0, 648, 880);
  // The page falls into shadow toward the spine.
  const s = g.createLinearGradient(left ? 648 : 0, 0, left ? 430 : 218, 0);
  s.addColorStop(0, "rgba(90,66,24,0.34)");
  s.addColorStop(1, "rgba(90,66,24,0)");
  g.fillStyle = s;
  g.fillRect(0, 0, 648, 880);
  draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lead: number) {
  let line = "";
  for (const word of text.split(" ")) {
    if (line && g.measureText(`${line} ${word}`).width > max) {
      g.fillText(line, x, y);
      y += lead;
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  g.fillText(line, x, y);
  return y + lead;
}

export default function book(t: Tools, pages: BookPage[]): Act & BookScene {
  const { scene, camera, keep, gold, coin } = t;
  const serif = fontOf("--font-fraunces", "Georgia, serif");
  const sans = fontOf("--font-inter", "Arial, sans-serif");
  const desk = new THREE.Group();
  scene.add(desk);

  const right = (p: BookPage | null) =>
    keep(
      sheet((g) => {
        g.fillStyle = "#a87a2a";
        g.fillRect(70, 118, 74, 5);
        if (!p) {
          g.fillStyle = "#050e24";
          g.font = `500 76px ${serif}`;
          wrap(g, "Cash Flow Mastery", 70, 240, 500, 84);
          g.font = `400 31px ${sans}`;
          g.fillStyle = "#425073";
          g.fillText("Four weeks with Carl Lewis", 70, 520);
          return;
        }
        g.fillStyle = "#7a5617";
        g.font = `700 35px ${sans}`;
        g.fillText(p.label, 70, 178);
        g.fillStyle = "#050e24";
        g.font = `600 76px ${serif}`;
        const y = wrap(g, p.title, 70, 278, 510, 80);
        g.fillStyle = "#ddd0b4";
        g.fillRect(70, y - 26, 508, 2);
        g.fillStyle = "#152246";
        g.font = `700 36px ${sans}`;
        g.fillText(p.date, 70, y + 36);
        g.fillStyle = "#152246";
        g.font = `500 31px ${sans}`;
        g.fillText(p.time, 70, y + 82);
      }, false),
    );
  /** The left-hand page: ledger rows, one more ticked for each week done. */
  const left = (done: number) =>
    keep(
      sheet((g) => {
        g.fillStyle = "#0b1e45";
        g.font = `600 31px ${sans}`;
        g.fillText("13-week forecast", 70, 128);
        for (let i = 0; i < 13; i++) {
          const y = 178 + i * 48;
          g.fillStyle = "#ddd0b4";
          g.fillRect(70, y + 14, 508, 1.5);
          const on = i < Math.round((done / 4) * 13);
          g.fillStyle = on ? "#a06d14" : "#c4b998";
          g.fillRect(118, y - 8, on ? 120 + ((i * 67) % 190) : 70, 12);
          g.fillStyle = "#5b6788";
          g.font = `500 23px ${sans}`;
          g.fillText(String(i + 1), 70, y + 4);
          if (!on) continue;
          g.strokeStyle = "#2f6d55";
          g.lineWidth = 5;
          g.beginPath();
          g.moveTo(538, y - 4);
          g.lineTo(549, y + 7);
          g.lineTo(572, y - 18);
          g.stroke();
        }
      }, true),
    );

  const paper = (map: THREE.Texture, side: THREE.Side) => {
    if (side === THREE.BackSide) {
      map.wrapS = THREE.RepeatWrapping;
      map.repeat.x = -1;
    }
    return keep(new THREE.MeshStandardMaterial({ map, side, color: "#d9d4c8", roughness: 0.95, envMapIntensity: 0.4 }));
  };

  /* Covers, blocks of pages, spine. */
  const box = keep(new THREE.BoxGeometry());
  const cream = keep(new THREE.MeshStandardMaterial({ color: "#e9dfc6", roughness: 0.9 }));
  const slab = (mat: THREE.Material, w: number, h: number, d: number, x: number, y: number) => {
    const b = new THREE.Mesh(box, mat);
    b.scale.set(w, h, d);
    b.position.set(x, y, 0);
    desk.add(b);
  };
  for (const s of [-1, 1]) {
    slab(t.navy, W + 0.13, 0.05, H + 0.2, s * (W / 2 + 0.06), -0.16);
    slab(gold, W + 0.17, 0.018, H + 0.24, s * (W / 2 + 0.06), -0.19);
    slab(cream, W - 0.02, 0.12, H - 0.02, s * (W / 2), -0.075);
  }

  const still = (map: THREE.Texture, s: number) => {
    const p = new THREE.Mesh(keep(new THREE.PlaneGeometry(W, H)), paper(map, THREE.FrontSide));
    p.rotation.x = -Math.PI / 2;
    p.position.set((s * W) / 2, -0.012, 0);
    desk.add(p);
  };
  const total = pages.length;
  still(left(0), -1);
  still(right(pages[total - 1]), 1);

  const leaves = pages.map((_, i) => {
    const geo = keep(new THREE.PlaneGeometry(W, H, SEG, 1));
    const front = new THREE.Mesh(geo, paper(right(i ? pages[i - 1] : null), THREE.FrontSide));
    const back = new THREE.Mesh(geo, paper(left(i + 1), THREE.BackSide));
    front.frustumCulled = back.frustumCulled = false;
    desk.add(front, back);
    return { geo, turn: 0, drawn: -1 };
  });

  function bend(i: number) {
    const leaf = leaves[i];
    if (leaf.drawn === leaf.turn) return;
    leaf.drawn = leaf.turn;
    const k = inOut(leaf.turn);
    const p = leaf.geo.attributes.position;
    const rest = (1 - k) * (total - i) * 0.007 + k * (i + 1) * 0.007;
    const lift = Math.sin(k * Math.PI);
    let x = 0;
    let y = rest;
    for (let s = 0; s <= SEG; s++) {
      for (const row of [0, 1]) {
        const at = row * (SEG + 1) + s;
        p.setXYZ(at, x, Math.max(y, rest), row ? H / 2 : -H / 2);
      }
      // The free edge leads and the paper near the spine follows it.
      const a = clamp(k * Math.PI + lift * ((s + 0.5) / SEG - 0.55) * 1.25, 0, Math.PI);
      x += (Math.cos(a) * W) / SEG;
      y += (Math.sin(a) * W) / SEG;
    }
    p.needsUpdate = true;
    leaf.geo.computeVertexNormals();
  }

  /* A stack of coins beside the book grows with the weeks. */
  const random = scatter(5);
  const PER = 4;
  const coins = new THREE.InstancedMesh(coin, gold, total * PER);
  coins.frustumCulled = false;
  desk.add(coins);
  const jitter = Array.from({ length: total * PER }, () => [random() - 0.5, random() - 0.5, random() * 6]);
  // The ledger lies on a light page, so it needs a shadow and not a glow.
  const shadow = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(5.1, 3.5)),
    keep(
      new THREE.MeshBasicMaterial({
        map: t.glow,
        color: "#0b1631",
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
      }),
    ),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0.1, -0.26, 0.16);
  desk.add(shadow);

  let target = t.still ? 1 : 0;
  let distance = 9;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(COIN, COIN, COIN);

  return {
    setTarget(week) {
      target = clamp(week, 0, total);
    },
    shape(aspect) {
      distance = fit(camera, 5.05, 3.1, aspect) + 0.6;
    },
    frame(f) {
      leaves.forEach((leaf, i) => {
        const goal = i < target ? 1 : 0;
        const speed = f.dt / 1.05;
        leaf.turn = t.still
          ? goal
          : goal > leaf.turn
            ? Math.min(1, leaf.turn + speed)
            : Math.max(0, leaf.turn - speed);
        bend(i);
      });
      const grown = leaves.reduce((a, l) => a + l.turn, 0) * PER;
      let n = 0;
      jitter.forEach(([a, b, spin], i) => {
        const k = clamp(grown - i);
        if (k <= 0) return;
        m.compose(
          pos.set(
            W + 0.5 + a * 0.03,
            -0.18 + COIN * STEP * (i + 0.5) + (1 - k * k) * 1.4,
            0.78 + b * 0.03,
          ),
          q.setFromEuler(e.set((1 - k) * 0.6, spin, 0)),
          one,
        );
        coins.setMatrixAt(n++, m);
      });
      coins.count = n;
      coins.instanceMatrix.needsUpdate = true;
      const sway = t.still ? 0 : Math.sin(f.clock * 0.3) * 0.03;
      desk.rotation.y = 0.07 + sway + f.px * 0.09;
      const pitch = 1.06 + f.py * 0.05;
      camera.position.set(0.42, Math.sin(pitch) * distance, Math.cos(pitch) * distance);
      camera.lookAt(0.42, 0.05, 0.05);
    },
  };
}
