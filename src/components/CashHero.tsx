"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { DEFAULTS, PAYMENT_TERMS, readForecast } from "@/lib/forecast";
import { formatUSD } from "@/lib/pricing";
import type { CashScene } from "@/lib/cashScene";

/**
 * The opening screen: the headline, and the thirteen-week forecast built in
 * front of the visitor out of coins and paper (see lib/cashScene.ts).
 *
 * The copy is server-rendered HTML and is readable before any of the 3D code
 * has arrived. There is no loading screen and nothing to skip: the scene plays
 * behind a page that already works. Without a graphics card, with data saving
 * on, or if the scene fails for any reason, a still picture takes its place.
 */
export default function CashHero({ children }: { children: React.ReactNode }) {
  const [days, setDays] = useState(DEFAULTS.collectionDays);
  const [mode, setMode] = useState<"waiting" | "live" | "picture">("waiting");
  const hero = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const scene = useRef<CashScene | null>(null);
  const daysNow = useRef(days);
  const group = useId();

  useEffect(() => {
    let cancelled = false;
    const saving = (navigator as { connection?: { saveData?: boolean } })
      .connection?.saveData;

    async function begin() {
      if (saving) return setMode("picture");
      try {
        const { createCashScene } = await import("@/lib/cashScene");
        if (cancelled || !hero.current || !stage.current || !canvas.current)
          return;
        const pick = (name: string) =>
          labels.current!.querySelector<HTMLElement>(`[data-label="${name}"]`)!;
        scene.current = createCashScene({
          canvas: canvas.current,
          hero: hero.current,
          stage: stage.current,
          days: daysNow.current,
          still: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          onLost: () => setMode("picture"),
          labels: {
            profit: pick("profit"),
            cash: pick("cash"),
            first: pick("first"),
            low: pick("low"),
            last: pick("last"),
            tip: pick("tip"),
          },
        });
        setMode(scene.current ? "live" : "picture");
      } catch (error) {
        console.warn("3D opening unavailable, showing the picture.", error);
        if (!cancelled) setMode("picture");
      }
    }

    // After the first paint, so the headline never waits for the coins.
    const idle = window.requestIdleCallback
      ? window.requestIdleCallback(() => void begin(), { timeout: 700 })
      : 0;
    const timer = idle ? 0 : window.setTimeout(() => void begin(), 120);
    return () => {
      cancelled = true;
      if (idle) window.cancelIdleCallback(idle);
      window.clearTimeout(timer);
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  const { low, runsOut } = useMemo(
    () => readForecast({ ...DEFAULTS, collectionDays: days }),
    [days],
  );

  const choose = (value: number) => {
    daysNow.current = value;
    setDays(value);
    scene.current?.setDays(value);
  };

  const label =
    "absolute left-0 top-0 whitespace-nowrap opacity-0 will-change-transform";

  return (
    <section
      ref={hero}
      className="hero-stage relative isolate overflow-hidden bg-ink-900 text-paper-100"
    >
      <canvas
        ref={canvas}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 -z-10 h-full w-full transition-opacity duration-700 ${
          mode === "live" ? "opacity-100" : "opacity-0"
        }`}
      />
      <div
        ref={labels}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 -z-10 overflow-hidden text-[12px] font-medium sm:text-[13px] ${
          mode === "live" ? "" : "invisible"
        }`}
      >
        <span data-label="profit" className={`${label} text-paper-100`}>
          Profit, on paper
        </span>
        <span data-label="cash" className={`${label} text-gold-400`}>
          Cash in the bank
        </span>
        <span data-label="first" className={`${label} text-paper-300`}>
          Week 1
        </span>
        <span
          data-label="low"
          className={`${label} font-semibold ${runsOut ? "text-signal-low-dark" : "text-gold-400"}`}
        >
          Week {runsOut ?? low.week}
        </span>
        <span data-label="last" className={`${label} text-paper-300`}>
          Week 13
        </span>
        <span
          data-label="tip"
          className={`${label} -mt-9 rounded-xs border border-gold-400/50 bg-ink-900/95 px-2.5 py-1.5 text-paper-100`}
        />
      </div>

      <div className="mx-auto grid w-full max-w-7xl gap-x-10 px-6 pb-8 pt-8 sm:px-8 lg:min-h-[clamp(34rem,calc(100svh-5rem),52rem)] lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:pb-7 lg:pt-7">
        <div data-scene-over className="lg:self-center">
          {children}
        </div>

        <div className="flex flex-col">
          <div
            ref={stage}
            className="relative mt-4 h-[19rem] sm:h-[24rem] lg:mt-0 lg:h-auto lg:min-h-[17rem] lg:flex-1"
          >
            {mode === "picture" && (
              // A finished render of the same scene, already sized and compressed.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src="/cash-hero.webp"
                alt="Thirteen weekly stacks of gold coins. They stand tall for eight weeks, then run out in week nine, while a line of paper invoices keeps climbing above them."
                className="absolute inset-0 h-full w-full object-contain"
              />
            )}
          </div>

          <div
            data-scene-over
            className="hero-panel relative mt-5 rounded-xs border border-paper-100/15 p-4 sm:px-5 sm:py-4"
          >
            <fieldset className="sm:flex sm:items-center sm:justify-between sm:gap-5">
              <legend className="contents">
                <span className="block text-[15px] font-medium text-paper-100">
                  When do your customers pay you?
                </span>
              </legend>
              <div className="mt-3 grid grid-cols-4 gap-1 rounded-xs border border-paper-100/15 bg-ink-900/70 p-1 sm:mt-0 sm:w-[19.5rem] sm:shrink-0">
                {PAYMENT_TERMS.map((value) => (
                  <label key={value} className="relative cursor-pointer">
                    <input
                      type="radio"
                      name={group}
                      value={value}
                      checked={days === value}
                      onChange={() => choose(value)}
                      className="peer sr-only"
                    />
                    <span className="flex min-h-11 items-center justify-center rounded-xs text-[14px] font-medium text-paper-300 transition-colors duration-300 hover:text-paper-50 peer-checked:bg-gold-500 peer-checked:text-ink-900 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-gold-400">
                      {value} days
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="mt-3.5 border-t border-paper-100/15 pt-3" aria-live="polite">
              <p
                className={`font-display text-[1.6rem] leading-tight transition-colors duration-500 sm:text-[1.9rem] ${
                  runsOut ? "text-signal-low-dark" : "text-signal-ok-dark"
                }`}
              >
                {runsOut
                  ? `Cash runs out in week ${runsOut}.`
                  : "Cash lasts all 13 weeks."}
              </p>
              <p className="mt-1 text-[14.5px] leading-relaxed text-paper-300">
                {runsOut
                  ? `Short by ${formatUSD(Math.abs(Math.round(low.closing)))} at the worst point, in a business that is making a profit.`
                  : `The tightest point is ${formatUSD(Math.round(low.closing))} in week ${low.week}. Same sales, same profit, paid sooner.`}
              </p>
            </div>
          </div>
          <p className="mt-2.5 text-[12px] leading-relaxed text-paper-300/85">
            Example business with {formatUSD(DEFAULTS.monthlySales)} monthly
            sales. Each coin is about USD 4,000.
          </p>
        </div>
      </div>
    </section>
  );
}
