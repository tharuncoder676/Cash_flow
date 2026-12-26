"use client";

import { useEffect, useRef } from "react";
import Scene3D from "./Scene3D";
import type { BookPage, BookScene } from "@/lib/scenes/book";

/** Turns the ledger to whichever week is being read. */
export default function BookTurner({
  pages,
  className,
}: {
  pages: BookPage[];
  className?: string;
}) {
  const book = useRef<{ scene: BookScene; redraw: () => void } | null>(null);
  const update = useRef(() => {});

  useEffect(() => {
    const weeks = Array.from(document.querySelectorAll(".deck-slot"));
    const beside = window.matchMedia("(min-width: 1024px)");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let last = -1;
    let auto = 0;
    const show = (week: number) => {
      if (week === last || !book.current) return;
      last = week;
      book.current.scene.setTarget(week);
      book.current.redraw();
    };
    update.current = () => {
      if (!beside.matches) return;
      const line = window.innerHeight * 0.62;
      show(weeks.filter((w) => w.getBoundingClientRect().top < line).length);
    };
    const onScroll = () => update.current();
    window.addEventListener("scroll", onScroll, { passive: true });
    // Above the list on a phone, so it leafs through the weeks by itself.
    let n = 0;
    const timer = window.setInterval(() => {
      if (beside.matches || !book.current || document.hidden) return;
      auto = still ? 1 : (n++ % pages.length) + 1;
      show(auto);
    }, 2600);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.clearInterval(timer);
    };
  }, [pages.length]);

  return (
    <Scene3D
      spec={{ name: "book", pages }}
      className={className}
      onReady={(act, redraw) => {
        book.current = { scene: act as unknown as BookScene, redraw };
        update.current();
      }}
    />
  );
}
