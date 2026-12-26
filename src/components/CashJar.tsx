"use client";

import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import Scene3D from "./Scene3D";
import { DEFAULTS, WEEKS, readForecast } from "@/lib/forecast";
import { formatUSD } from "@/lib/pricing";
import type { JarScene } from "@/lib/scenes/jar";

const ForecastModel = lazy(() => import("./ForecastModel"));

/**
 * One question, asked of a jar of money.
 *
 * The opening shows the problem: a profitable business whose cash runs out in
 * week nine. This lets the visitor fix it. They change one thing and watch the
 * same thirteen weeks again. The figures come from the same model as the
 * opening, and the full calculator is one click away for anyone who wants it.
 */
const CHOICES = [
  { id: "nothing", label: "Change nothing", inputs: DEFAULTS },
  {
    id: "sooner",
    label: "Customers pay two weeks sooner",
    inputs: { ...DEFAULTS, collectionDays: DEFAULTS.collectionDays - 15 },
  },
  {
    id: "later",
    label: "Suppliers agree to wait two more weeks",
    inputs: { ...DEFAULTS, supplierDays: DEFAULTS.supplierDays + 15 },
  },
] as const;

const WEEK_MS = 560;
/** The week the tax bill lands is held a little longer than the others. */
const HOLD_MS = 1700;

export default function CashJar() {
  const [choice, setChoice] = useState(0);
  const [week, setWeek] = useState(0);
  const [seen, setSeen] = useState(false);
  const [ready, setReady] = useState(false);
  const started = seen && ready;
  const [run, setRun] = useState(0);
  const [own, setOwn] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const scene = useRef<{ jar: JarScene; redraw: () => void } | null>(null);
  const cashNow = useRef<number>(DEFAULTS.openingCash);

  const { points, low, runsOut } = useMemo(
    () => readForecast(CHOICES[choice].inputs),
    [choice],
  );
  const end = runsOut ?? WEEKS;
  const done = started && week === end;
  const cash = week === 0 ? DEFAULTS.openingCash : points[week - 1].closing;

  // The first run starts by itself, once the jar is properly in view.
  useEffect(() => {
    const node = panel.current;
    if (!node) return;
    let timer = 0;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setSeen(true);
        io.disconnect();
        // Do not wait for ever for the 3D: the words work without it.
        timer = window.setTimeout(() => setReady(true), 3000);
      },
      { threshold: 0.45 },
    );
    io.observe(node);
    return () => {
      io.disconnect();
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!started) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let timer = 0;
    const step = (next: number) => {
      setWeek(next);
      if (next >= end) return;
      timer = window.setTimeout(
        () => step(next + 1),
        points[next - 1]?.note ? HOLD_MS : next === 0 ? 1300 : WEEK_MS,
      );
    };
    timer = window.setTimeout(() => step(still ? end : 0), 0);
    return () => window.clearTimeout(timer);
  }, [started, run, end, points]);

  useEffect(() => {
    cashNow.current = cash;
    scene.current?.jar.show(cash);
    scene.current?.redraw();
  }, [cash, week]);

  const note = week > 0 ? points[week - 1].note : undefined;

  return (
    <>
      <div className="grid gap-x-14 gap-y-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <div className="lg:self-end">
          <p className="font-mono text-[12px] uppercase tracking-[0.18em] text-gold-700">
            Your turn
          </p>
          <h2 className="mt-4 font-display text-[1.9rem] leading-[1.1] tracking-[-0.02em] text-balance text-ink-900 sm:text-[2.6rem] lg:text-5xl">
            What would you change?
          </h2>
          <p className="mt-4 max-w-lg text-[16.5px] leading-[1.6] text-ink-500">
            This business makes a profit, and its cash still runs out in week 9.
            Change one thing and watch the same 13 weeks again.
          </p>
        </div>

        {/* Under the jar on a phone, so both are in view when it is tapped. */}
        <div className="order-1 lg:order-none lg:col-start-1">
          <fieldset>
            <legend className="sr-only">Change one thing</legend>
            <div className="grid gap-2.5">
              {CHOICES.map((c, i) => {
                const on = i === choice;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      setChoice(i);
                      setSeen(true);
                      setReady(true);
                      setRun((n) => n + 1);
                    }}
                    className={`jar-choice flex min-h-14 items-center gap-4 rounded-xs border px-4 py-3 text-left text-[16.5px] font-medium leading-snug sm:px-5 ${
                      on
                        ? "is-on border-ink-900 bg-ink-900 text-paper-50"
                        : "border-ink-700/20 bg-paper-50 text-ink-800 hover:border-gold-600"
                    }`}
                  >
                    <span aria-hidden="true" className="jar-choice-coin" />
                    {c.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <button
            type="button"
            aria-expanded={own}
            onClick={() => setOwn((v) => !v)}
            className="mt-5 min-h-6 text-[15.5px] font-medium text-gold-700 underline decoration-gold-600/50 underline-offset-4 hover:text-ink-900"
          >
            {own ? "Hide the calculator" : "Use my own numbers"}
          </button>
        </div>

        <div
          ref={panel}
          className="jar-room relative overflow-hidden rounded-xs text-paper-100 lg:col-start-2 lg:row-span-2 lg:row-start-1"
        >
          <Scene3D
            spec={{ name: "jar" }}
            className="h-[18.5rem] sm:h-[27rem] lg:h-[29rem]"
            onReady={(act, redraw) => {
              scene.current = { jar: act as unknown as JarScene, redraw };
              scene.current.jar.show(cashNow.current);
              redraw();
            }}
            onShown={() => setReady(true)}
          >
            <FlatJar level={Math.max(0, cash) / 90_000} />
          </Scene3D>

          <div className="border-t border-paper-100/12 bg-ink-900/70 px-5 py-4 sm:px-7 sm:py-5">
            <div aria-hidden="true" className="flex items-center gap-1.5">
              {points.map((p) => (
                <span
                  key={p.week}
                  className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${
                    p.week > week
                      ? "bg-paper-100/15"
                      : p.closing < 0
                        ? "bg-signal-low-dark"
                        : "bg-gold-400"
                  }`}
                />
              ))}
            </div>
            <div className="mt-3.5 min-h-[5.9rem] sm:min-h-[5.75rem]" role="status">
              {done ? (
                <>
                  <p
                    className={`font-display text-[1.65rem] leading-tight sm:text-[2rem] ${
                      runsOut ? "text-signal-low-dark" : "text-signal-ok-dark"
                    }`}
                  >
                    {runsOut
                      ? `Empty in week ${runsOut}.`
                      : "The jar never runs out."}
                  </p>
                  <p className="mt-1.5 text-[15.5px] leading-relaxed text-paper-300">
                    {runsOut
                      ? "The tax bill arrived before the customers paid. Sales were fine. So was profit."
                      : `Even in week ${low.week} there is ${formatUSD(Math.round(low.closing))} left. Same sales, same profit, one change.`}
                  </p>
                </>
              ) : (
                <div aria-hidden="true">
                  <p className="count font-display text-[1.65rem] leading-tight text-paper-50 sm:text-[2rem]">
                    {week === 0 ? "Today" : `Week ${week}`}
                  </p>
                  <p className="count mt-1.5 text-[15.5px] leading-relaxed text-paper-300">
                    {note
                      ? "The quarterly tax bill is due."
                      : `${formatUSD(Math.round(cash / 1000) * 1000)} in the bank`}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      <p className="mt-4 text-[13.5px] leading-relaxed text-ink-400 lg:text-right">
        Example business with {formatUSD(DEFAULTS.monthlySales)} monthly sales.
        Each coin left in the jar is about USD 1,000.
      </p>

      {own && (
        <div className="mx-auto mt-8 max-w-4xl">
          <Suspense
            fallback={<div className="h-[34rem] rounded-xs bg-ink-900" />}
          >
            <ForecastModel />
          </Suspense>
        </div>
      )}
    </>
  );
}

/** The jar without 3D. */
function FlatJar({ level }: { level: number }) {
  const h = 128 * Math.min(level, 1);
  return (
    <svg viewBox="0 0 200 220" className="h-[80%]" aria-hidden="true">
      <rect
        x="38"
        y={196 - h}
        width="124"
        height={h}
        fill="var(--color-gold-400)"
        style={{ transition: "all 0.5s var(--ease-out-expo)" }}
      />
      <path
        d="M60 14h80v14c0 10 26 14 26 34v124c0 8-6 14-14 14H48c-8 0-14-6-14-14V62c0-20 26-24 26-34z"
        fill="none"
        stroke="var(--color-paper-300)"
        strokeWidth="3"
      />
    </svg>
  );
}
