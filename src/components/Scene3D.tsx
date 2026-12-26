"use client";

import { useEffect, useRef, useState } from "react";
import type { BookPage } from "@/lib/scenes/book";
import type { Act, Mounted, Tools } from "@/lib/threeKit";

export type SceneSpec =
  | { name: "jar" }
  | { name: "book"; pages: BookPage[] }
  | { name: "outcome"; index: number }
  | { name: "closing" };

/** About how long the opening scene needs the page to itself. */
const OPENING_MS = 7500;

const fontsOrSoon = () =>
  Promise.race([
    document.fonts?.ready,
    new Promise((done) => window.setTimeout(done, 1500)),
  ]);

async function builder(spec: SceneSpec): Promise<(t: Tools) => Act> {
  switch (spec.name) {
    case "jar":
      return (await import("@/lib/scenes/jar")).default;
    case "book": {
      const make = (await import("@/lib/scenes/book")).default;
      return (t) => make(t, spec.pages);
    }
    case "outcome": {
      const make = (await import("@/lib/scenes/outcomes")).default;
      return (t) => make(t, spec.index);
    }
    case "closing":
      return (await import("@/lib/scenes/closing")).default;
  }
}

/**
 * A 3D drawing in an ordinary box on the page.
 *
 * Nothing is fetched until the box is about a screen away. `children` is the
 * flat version: it is what people see without JavaScript, without a graphics
 * card, with data saving on, or if anything at all goes wrong.
 */
export default function Scene3D({
  spec,
  className = "",
  children,
  onReady,
  onShown,
}: {
  spec: SceneSpec;
  className?: string;
  children?: React.ReactNode;
  /** The scene's own controls, and a way to redraw it when motion is off. */
  onReady?: (act: Act, redraw: () => void) => void;
  /** The scene, or its flat version, can now be seen. */
  onShown?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<"waiting" | "live" | "flat">("waiting");
  // Read once: a scene is built from its first spec and never rebuilt.
  const first = useRef({ spec, onReady, onShown });

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    let gone = false;
    let mounted: Mounted | null = null;

    const flat = () => {
      setMode("flat");
      first.current.onShown?.();
    };
    async function start() {
      const saving = (navigator as { connection?: { saveData?: boolean } })
        .connection?.saveData;
      if (saving) return flat();
      try {
        const [{ sharedStudio }, build] = await Promise.all([
          import("@/lib/threeKit"),
          builder(first.current.spec),
          // The ledger's pages are lettered in the site's own typeface.
          first.current.spec.name === "book" && fontsOrSoon(),
        ]);
        if (gone || !canvas.current) return;
        const studio = sharedStudio();
        if (!studio) return flat();
        let act: Act | null = null;
        mounted = studio.add(
          canvas.current,
          window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          (t) => (act = build(t)),
          flat,
        );
        first.current.onReady?.(act!, mounted.redraw);
        await mounted.ready;
        if (gone) return;
        setMode("live");
        first.current.onShown?.();
      } catch (error) {
        console.warn("3D drawing unavailable, showing the flat one.", error);
        if (!gone) flat();
      }
    }

    let timer = 0;
    const begin = () => {
      near.disconnect();
      here.disconnect();
      window.clearTimeout(timer);
      void start();
    };
    const near = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        near.disconnect();
        // The opening plays first. A scene that is only nearby waits for it.
        const wait = Math.max(0, OPENING_MS - performance.now());
        timer = window.setTimeout(begin, wait);
      },
      { rootMargin: "900px 0px" },
    );
    near.observe(node);
    const here = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) begin();
    });
    here.observe(node);
    return () => {
      gone = true;
      near.disconnect();
      here.disconnect();
      window.clearTimeout(timer);
      mounted?.dispose();
    };
  }, []);

  return (
    <div ref={box} aria-hidden="true" data-mode={mode} className={`scene3d relative ${className}`}>
      <canvas
        ref={canvas}
        className={`absolute inset-0 h-full w-full transition-opacity duration-700 ${
          mode === "live" ? "opacity-100" : "opacity-0"
        }`}
      />
      {mode !== "live" && children && (
        <div className="scene3d-flat absolute inset-0 flex items-center justify-center">
          {children}
        </div>
      )}
    </div>
  );
}
