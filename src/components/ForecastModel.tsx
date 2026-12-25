"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Honeypot, useFillTimer } from "./FormGuard";
import { formatUSD } from "@/lib/pricing";

/* ------------------------------------------------------------------ */
/* The model                                                           */
/* ------------------------------------------------------------------ */

const WEEKS = 13;
const WEEKS_PER_MONTH = 4.333;

type Inputs = {
  /** Monthly sales, in USD. */
  monthlySales: number;
  /** Cash in the bank the week the forecast starts. */
  openingCash: number;
  /** Days customers take to pay. */
  collectionDays: number;
  /** Days taken to pay suppliers. */
  supplierDays: number;
};

const DEFAULTS: Inputs = {
  monthlySales: 420_000,
  openingCash: 60_000,
  collectionDays: 60,
  supplierDays: 30,
};

const DIRECT_COST_RATE = 0.62;
/* Fixed cost is held as a SHARE of sales rather than an absolute figure.
   Once monthly sales became an input, a hard USD 138k of overhead turned a
   small business into a catastrophic loss-maker the moment you dragged
   revenue down — which would have been a modelling artefact, not a lesson.
   At 0.3286 the business clears roughly 5% net at every revenue, so the
   premise holds: it is profitable the whole way through. */
const FIXED_COST_RATE = 138_000 / 420_000;

/**
 * Materials and work-in-progress sit for this long before the sale they
 * serve, so cash leaves ahead of the revenue that funds it.
 */
const STOCK_DAYS = 40;

/** UAE VAT, paid quarterly — the week it lands is the week most owners feel. */
const VAT_RATE = 0.05;
const VAT_WEEK = 9;

/** The four answers offered up front. Anything else is a slider away. */
const PAYMENT_TERMS = [30, 45, 60, 90] as const;

/* Growth is held fixed rather than exposed: it is the figure an owner is
   least likely to know precisely. It is disclosed with the assumptions. */
const GROWTH = 3;

export type ForecastPoint = {
  week: number;
  receipts: number;
  outflows: number;
  closing: number;
  /**
   * Opening cash plus profit earned to date, on an accrual basis: what the
   * bank balance WOULD read if every invoice were paid the moment it was
   * raised. Plotted against `closing`, the gap between the two is the whole
   * subject of the course — the headline says "profitable on paper, tight
   * on cash", and until this existed the chart only drew the second half.
   */
  earned: number;
  /** Set on the week the quarterly VAT payment falls due. */
  note?: string;
};

/**
 * A deliberately simple weekly cash model: sales grow, customers pay late,
 * suppliers and payroll do not wait. It is the shape of the problem the
 * course teaches, not a substitute for a real forecast — the UI says so.
 *
 * The business is profitable throughout. Gross margin is 38% on USD 420k of
 * monthly sales, against USD 138k of fixed cost — roughly USD 22k of monthly
 * profit. Every cash problem the chart shows is a timing problem.
 */
export function runForecast({
  monthlySales,
  openingCash,
  collectionDays,
  supplierDays,
}: Inputs): ForecastPoint[] {
  const baseWeeklySales = monthlySales / WEEKS_PER_MONTH;
  const weeklyGrowth = (1 + GROWTH / 100) ** (1 / WEEKS_PER_MONTH);

  // Sales for any week, including negative weeks — the trading history that
  // produces receipts inside the forecast window.
  const salesAt = (week: number) => baseWeeklySales * weeklyGrowth ** week;

  const collectionLag = collectionDays / 7;
  // Materials are paid (STOCK_DAYS - supplierDays) before the sale they serve.
  // When suppliers are paid faster than stock turns, this goes negative and
  // cash leaves the business ahead of the revenue it funds.
  const supplierLead = (STOCK_DAYS - supplierDays) / 7;
  const weeklyFixed = (monthlySales * FIXED_COST_RATE) / WEEKS_PER_MONTH;
  const quarterlyVat = monthlySales * 3 * VAT_RATE;

  const points: ForecastPoint[] = [];
  let closing = openingCash;
  let earned = openingCash;

  for (let week = 1; week <= WEEKS; week++) {
    /* ---- Cash: when the money actually moves ---- */
    const receipts = salesAt(week - collectionLag);
    const supplierPayments = salesAt(week + supplierLead) * DIRECT_COST_RATE;
    const vat = week === VAT_WEEK ? quarterlyVat : 0;
    const outflows = supplierPayments + weeklyFixed + vat;
    closing = closing + receipts - outflows;

    /* ---- Profit: when the work is done, regardless of who has paid ----
       VAT is deliberately excluded. It is collected on the government's
       behalf and was never profit, so charging it here would flatter the
       cash line's case by widening the gap with money that was never the
       owner's to begin with. */
    const revenue = salesAt(week);
    earned += revenue * (1 - DIRECT_COST_RATE) - weeklyFixed;

    points.push({
      week,
      receipts,
      outflows,
      closing,
      earned,
      note: vat > 0 ? "Quarterly VAT" : undefined,
    });
  }

  return points;
}

/* ------------------------------------------------------------------ */
/* Chart geometry                                                      */
/* ------------------------------------------------------------------ */

type Geometry = {
  W: number;
  H: number;
  PAD: { top: number; right: number; bottom: number; left: number };
};

const WIDE: Geometry = {
  W: 760,
  H: 264,
  PAD: { top: 22, right: 20, bottom: 34, left: 62 },
};

const NARROW: Geometry = {
  W: 360,
  H: 260,
  PAD: { top: 20, right: 12, bottom: 30, left: 42 },
};

/**
 * Monotone cubic through the points (Fritsch–Carlson).
 *
 * An ordinary smooth curve overshoots at a cliff: it drew cash rising just
 * before the VAT payment and falling further after it, neither of which the
 * model says. This one never passes a value the data does not reach.
 */
function smoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length < 2) return "";
  const slope = pts
    .slice(1)
    .map((p, i) => (p.y - pts[i].y) / (p.x - pts[i].x));
  const tangent = pts.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === pts.length - 1) return slope[i - 1];
    const a = slope[i - 1];
    const b = slope[i];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i];
    const q = pts[i + 1];
    const h = (q.x - p.x) / 3;
    d += ` C ${(p.x + h).toFixed(2)} ${(p.y + tangent[i] * h).toFixed(2)}, ${(q.x - h).toFixed(2)} ${(q.y - tangent[i + 1] * h).toFixed(2)}, ${q.x.toFixed(2)} ${q.y.toFixed(2)}`;
  }
  return d;
}

const lowest = (points: ForecastPoint[]) =>
  points.reduce((a, b) => (b.closing < a.closing ? b : a));

function compactUSD(n: number): string {
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  if (abs >= 1000) return `${sign}${Math.round(abs / 1000)}k`;
  return `${sign}${Math.round(abs)}`;
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function ForecastModel() {
  const [inputs, setInputs] = useState<Inputs>(DEFAULTS);
  const gradId = useId();
  const clipId = useId();
  const glowId = useId();
  const termsName = useId();

  /**
   * The line draws itself once, on first paint. After that the chart
   * responds instantly to the sliders — an intro animation replaying on
   * every drag would fight the interaction rather than support it.
   */
  const figureRef = useRef<HTMLElement>(null);
  const [drawn, setDrawn] = useState(false);
  const [touched, setTouched] = useState(false);

  /* What the chart is drawing. It glides to a newly chosen answer, while the
     sentence above it changes at once. */
  const [chartDays, setChartDays] = useState(DEFAULTS.collectionDays);
  const glide = useRef(0);
  useEffect(() => () => cancelAnimationFrame(glide.current), []);

  useEffect(() => {
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    // Every path schedules the state change rather than setting it inline —
    // a synchronous setState here would cascade an extra render.
    let timer = 0;
    const start = (delay: number) => {
      timer = window.setTimeout(() => setDrawn(true), delay);
    };

    if (reduced) {
      start(0);
      return () => window.clearTimeout(timer);
    }

    const node = figureRef.current;
    if (!node) return;

    if (node.getBoundingClientRect().top < window.innerHeight) {
      start(180);
      return () => window.clearTimeout(timer);
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        start(0);
        io.disconnect();
      },
      { threshold: 0.25 },
    );
    io.observe(node);
    return () => {
      io.disconnect();
      window.clearTimeout(timer);
    };
  }, []);

  // Phone-sized viewBox below 640px, so the chart's own type stays readable.
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const apply = () => setNarrow(mq.matches);
    const id = requestAnimationFrame(apply);
    mq.addEventListener("change", apply);
    return () => {
      cancelAnimationFrame(id);
      mq.removeEventListener("change", apply);
    };
  }, []);

  const G = narrow ? NARROW : WIDE;
  const { W, H, PAD } = G;
  const PLOT_W = W - PAD.left - PAD.right;
  const PLOT_H = H - PAD.top - PAD.bottom;

  const { points, marker, geometry } = useMemo(() => {
    const points = runForecast({ ...inputs, collectionDays: chartDays });

    // The week the money runs out, or the tightest week if it never does.
    const low = points.find((p) => p.closing < 0) ?? lowest(points);

    // The scale covers every answer on offer, so choosing one moves the line
    // rather than quietly redrawing the axis underneath it.
    const reach = [PAYMENT_TERMS[0], PAYMENT_TERMS[3]].flatMap((days) =>
      runForecast({ ...inputs, collectionDays: days }),
    );
    // The domain has to hold both lines now: profit climbs well above the
    // cash line, and the whole point is to see how far apart they get.
    const max = Math.max(
      ...points.map((p) => Math.max(p.closing, p.earned)),
      ...reach.map((p) => p.closing),
      inputs.openingCash,
    );
    const min = Math.min(
      ...points.map((p) => p.closing),
      ...reach.map((p) => p.closing),
      0,
    );

    // Pad the domain so the line never touches the frame.
    const span = Math.max(max - min, 1);
    const top = max + span * 0.14;
    const bottom = min - span * 0.14;

    const x = (week: number) =>
      PAD.left + ((week - 1) / (WEEKS - 1)) * PLOT_W;
    const y = (value: number) =>
      PAD.top + ((top - value) / (top - bottom)) * PLOT_H;

    const coords = points.map((p) => ({ x: x(p.week), y: y(p.closing) }));
    const line = smoothPath(coords);
    const earnedLine = smoothPath(
      points.map((p) => ({ x: x(p.week), y: y(p.earned) })),
    );
    const area = `${line} L ${PAD.left + PLOT_W} ${y(bottom)} L ${PAD.left} ${y(bottom)} Z`;
    // The region *above* the curve. Intersected with the below-zero band it
    // yields exactly the deficit — so the red tint only appears where the
    // business is genuinely overdrawn, not across the whole floor.
    const aboveArea = `${line} L ${PAD.left + PLOT_W} ${PAD.top} L ${PAD.left} ${PAD.top} Z`;

    return {
      points,
      marker: low,
      geometry: {
        x,
        y,
        coords,
        line,
        earnedLine,
        area,
        aboveArea,
        zeroY: y(0),
        bottomY: y(bottom),
      },
    };
  }, [inputs, chartDays, PAD, PLOT_W, PLOT_H]);

  const chartNegative = marker.closing < 0;

  // The answer in words comes from the chosen figures, not from the chart
  // while it is still moving.
  const answer = useMemo(() => {
    const result = runForecast(inputs);
    return {
      low: lowest(result),
      runsOut: result.find((p) => p.closing < 0)?.week ?? null,
    };
  }, [inputs]);
  const { low, runsOut } = answer;

  const set = (key: keyof Inputs) => (value: number) => {
    if (!touched) setTouched(true);
    setInputs((prev) => ({ ...prev, [key]: value }));
    if (key === "collectionDays") {
      cancelAnimationFrame(glide.current);
      setChartDays(value);
    }
  };

  const choose = (days: number) => {
    setTouched(true);
    setDrawn(true);
    setInputs((prev) => ({ ...prev, collectionDays: days }));
    cancelAnimationFrame(glide.current);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setChartDays(days);
      return;
    }
    const from = chartDays;
    let began = 0;
    const step = (now: number) => {
      began ||= now;
      const t = Math.min((now - began) / 650, 1);
      setChartDays(from + (days - from) * (1 - (1 - t) ** 3));
      if (t < 1) glide.current = requestAnimationFrame(step);
    };
    glide.current = requestAnimationFrame(step);
  };

  // Transitions are on only while the user is driving the sliders; during
  // the intro the draw animation owns the line.
  const liveTransition = drawn && touched;

  return (
    <figure
      ref={figureRef}
      className="group relative overflow-hidden rounded-xs border border-paper-100/10 bg-ink-900 shadow-[0_30px_80px_-40px_rgba(5,14,36,0.9)] transition-shadow duration-700 hover:shadow-[0_36px_90px_-38px_rgba(5,14,36,1)]"
    >
      {/* The question ------------------------------------------------ */}
      <figcaption className="px-5 pt-5 sm:px-7 sm:pt-6">
        <fieldset>
          <legend className="font-display text-[1.35rem] leading-snug text-paper-100 sm:text-2xl">
            How long do your customers take to pay?
          </legend>
          <div className="mt-3.5 grid grid-cols-4 gap-1 rounded-xs border border-paper-100/12 bg-ink-800 p-1">
            {PAYMENT_TERMS.map((days) => (
              <label key={days} className="relative cursor-pointer">
                <input
                  type="radio"
                  name={termsName}
                  value={days}
                  checked={inputs.collectionDays === days}
                  onChange={() => choose(days)}
                  className="peer sr-only"
                />
                <span className="flex min-h-11 items-center justify-center rounded-xs text-[14px] font-medium text-paper-300/80 transition-colors duration-300 hover:text-paper-100 peer-checked:bg-gold-500 peer-checked:text-ink-900 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-gold-400 sm:text-[15px]">
                  {days} days
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {/* The answer, in words, before the chart that explains it. */}
        <div className="mt-5" aria-live="polite">
          <p
            className={`font-display text-[1.65rem] leading-tight transition-colors duration-500 sm:text-[2rem] ${
              runsOut ? "text-signal-low-dark" : "text-signal-ok-dark"
            }`}
          >
            {runsOut
              ? `Cash runs out in week ${runsOut}.`
              : "Cash lasts all 13 weeks."}
          </p>
          <p className="mt-1.5 text-[14.5px] leading-relaxed text-paper-300/80 sm:text-[15px]">
            {runsOut
              ? `Short by ${formatUSD(Math.abs(Math.round(low.closing)))} at the worst point, in a business that is making a profit.`
              : `The tightest point is ${formatUSD(Math.round(low.closing))} in week ${low.week}.${
                  inputs.collectionDays < DEFAULTS.collectionDays
                    ? " Same sales, same profit, paid sooner."
                    : ""
                }`}
          </p>
        </div>

        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
          <span className="flex items-center gap-2 text-paper-300/80">
            <svg width="20" height="4" aria-hidden="true">
              <line x1="0" y1="2" x2="20" y2="2" stroke="#fbf8f1" strokeOpacity="0.7" strokeWidth="1.5" strokeDasharray="4 3" />
            </svg>
            Profit on paper
          </span>
          <span className="flex items-center gap-2 text-gold-400">
            <svg width="20" height="4" aria-hidden="true">
              <line x1="0" y1="2" x2="20" y2="2" stroke="#e8bc6c" strokeWidth="2.5" />
            </svg>
            Cash in the bank
          </span>
        </div>
      </figcaption>

      {/* Chart ------------------------------------------------------- */}
      <div className="px-1.5 pt-3 sm:px-3">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full"
          role="img"
          aria-label={`Line chart of cash in the bank across thirteen weeks, against profit earned. The low point is week ${low.week} at ${formatUSD(Math.round(low.closing))}.`}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#d4a24c" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#d4a24c" stopOpacity="0" />
            </linearGradient>
            {/* Everything below the zero line, for the deficit tint. */}
            <filter id={glowId} x="-20%" y="-40%" width="140%" height="180%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <clipPath id={clipId}>
              <rect
                x={PAD.left}
                y={geometry.zeroY}
                width={PLOT_W}
                height={Math.max(geometry.bottomY - geometry.zeroY, 0)}
              />
            </clipPath>
          </defs>

          {/* Week gridlines — faint, every other week */}
          {points
            .filter((p) => p.week % 4 === 1)
            .map((p) => (
              <line
                key={`grid-${p.week}`}
                x1={geometry.x(p.week)}
                x2={geometry.x(p.week)}
                y1={PAD.top}
                y2={PAD.top + PLOT_H}
                stroke="#fbf8f1"
                strokeOpacity="0.05"
              />
            ))}

          {/* Area under the curve */}
          <path
            d={geometry.area}
            fill={`url(#${gradId})`}
            style={{
              opacity: drawn ? 1 : 0,
              transition: liveTransition
                ? "none"
                : "opacity 0.7s 0.75s var(--ease-out-soft)",
            }}
          />
          {/* Deficit only — below zero and above the curve */}
          <path
            d={geometry.aboveArea}
            fill="#b4472f"
            fillOpacity="0.34"
            clipPath={`url(#${clipId})`}
            style={{
              opacity: drawn ? 1 : 0,
              transition: liveTransition
                ? "none"
                : "opacity 0.7s 0.85s var(--ease-out-soft)",
            }}
          />

          {/* Zero line — the one that matters */}
          <line
            x1={PAD.left}
            x2={PAD.left + PLOT_W}
            y1={geometry.zeroY}
            y2={geometry.zeroY}
            stroke={chartNegative ? "#b4472f" : "#fbf8f1"}
            strokeOpacity={chartNegative ? 0.9 : 0.25}
            strokeDasharray="3 4"
          />
          <text
            x={PAD.left - 10}
            y={geometry.zeroY + 4}
            textAnchor="end"
            className="font-mono"
            fontSize={narrow ? 11 : 13}
            fill={chartNegative ? "#f0917a" : "#fbf8f1"}
            fillOpacity={chartNegative ? 1 : 0.6}
          >
            0
          </text>

          {/* Opening-cash reference */}
          <text
            x={PAD.left - 10}
            y={geometry.y(inputs.openingCash) + 4}
            textAnchor="end"
            className="font-mono"
            fontSize={narrow ? 11 : 13}
            fill="#fbf8f1"
            fillOpacity="0.6"
          >
            {compactUSD(inputs.openingCash)}
          </text>

          {/* Profit earned — dashed, because it is the "on paper" figure:
              money the business has made but not yet collected. Drawn under
              the cash line so cash stays the protagonist. */}
          <path
            d={geometry.earnedLine}
            fill="none"
            stroke="#fbf8f1"
            strokeOpacity="0.62"
            strokeWidth="1.6"
            strokeDasharray="5 4"
            strokeLinecap="round"
            style={{
              opacity: drawn ? 1 : 0,
              transition: liveTransition
                ? "none"
                : "opacity 0.9s 0.5s var(--ease-out-soft)",
            }}
          />

          {/* The line — draws left to right on first view */}
          <path
            d={geometry.line}
            fill="none"
            stroke="#e8bc6c"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            filter={`url(#${glowId})`}
            style={{
              // 2200 comfortably exceeds the path length at this viewBox.
              strokeDasharray: 2200,
              strokeDashoffset: drawn ? 0 : 2200,
              transition: liveTransition
                ? "none"
                : "stroke-dashoffset 1.5s var(--ease-out-expo)",
            }}
          />

          {/* The stretch below zero, in red */}
          <path
            d={geometry.line}
            fill="none"
            stroke="#f0917a"
            strokeWidth="2.75"
            strokeLinecap="round"
            clipPath={`url(#${clipId})`}
            style={{
              opacity: drawn ? 1 : 0,
              transition: liveTransition
                ? "none"
                : "opacity 0.5s 1.2s var(--ease-out-soft)",
            }}
          />

          {/* The quarterly VAT payment — labelled, because an unexplained
              cliff teaches nothing. */}
          <line
            x1={geometry.x(VAT_WEEK)}
            x2={geometry.x(VAT_WEEK)}
            y1={PAD.top}
            y2={PAD.top + PLOT_H}
            stroke="#fbf8f1"
            strokeOpacity="0.18"
            style={{
              transform: drawn ? "scaleY(1)" : "scaleY(0)",
              transformOrigin: "center top",
              transition: liveTransition
                ? "none"
                : "transform 0.6s 1.0s var(--ease-out-expo)",
            }}
          />
          <text
            x={geometry.x(VAT_WEEK) - 8}
            y={PAD.top + 11}
            textAnchor="end"
            className="font-mono"
            fontSize={narrow ? 10.5 : 12.5}
            fill="#fbf8f1"
            fillOpacity="0.65"
            style={{
              opacity: drawn ? 1 : 0,
              transition: liveTransition
                ? "none"
                : "opacity 0.5s 1.2s var(--ease-out-soft)",
            }}
          >
            VAT bill due
          </text>

          {/* The gap — from cash up to profit, in the worst week. This single
              measurement is what the course is about. */}
          <line
            x1={geometry.x(marker.week)}
            x2={geometry.x(marker.week)}
            y1={geometry.y(marker.earned)}
            y2={geometry.y(marker.closing)}
            stroke="#fbf8f1"
            strokeOpacity="0.55"
            strokeWidth="1"
            style={{
              opacity: drawn ? 1 : 0,
              transition: liveTransition
                ? "none"
                : "opacity 0.5s 1.5s var(--ease-out-soft)",
            }}
          />
          <circle
            cx={geometry.x(marker.week)}
            cy={geometry.y(marker.earned)}
            r="3.5"
            fill="#050e24"
            stroke="#fbf8f1"
            strokeOpacity="0.8"
            strokeWidth="1.5"
            style={{ opacity: drawn ? 1 : 0, transition: liveTransition ? "none" : "opacity 0.5s 1.5s var(--ease-out-soft)" }}
          />
          {/* Left out when the two lines sit too close to fit it between them. */}
          {geometry.y(marker.closing) - geometry.y(marker.earned) > 28 && (
            <text
              x={geometry.x(marker.week) + (marker.week > 10 ? -9 : 9)}
              textAnchor={marker.week > 10 ? "end" : "start"}
              y={(geometry.y(marker.earned) + geometry.y(marker.closing)) / 2 + 4}
              className="font-mono"
              // The one number the chart exists to show. The viewBox is scaled
              // down to fit the card, so 10.5 rendered at ~8.6px — smaller than
              // the axis ticks it should outrank.
              fontSize={narrow ? 12 : 15}
              fontWeight="700"
              fill="#fbf8f1"
              style={{ opacity: drawn ? 1 : 0, transition: liveTransition ? "none" : "opacity 0.5s 1.6s var(--ease-out-soft)" }}
            >
              USD {compactUSD(marker.earned - marker.closing)} gap
            </text>
          )}

          {/* Low-point marker */}
          <line
            x1={geometry.x(marker.week)}
            x2={geometry.x(marker.week)}
            y1={geometry.y(marker.closing)}
            y2={PAD.top + PLOT_H}
            stroke={chartNegative ? "#b4472f" : "#e8bc6c"}
            strokeOpacity="0.5"
            strokeDasharray="2 3"
          />
          <circle
            cx={geometry.x(marker.week)}
            cy={geometry.y(marker.closing)}
            r="5.5"
            fill="#050e24"
            stroke={chartNegative ? "#f0917a" : "#e8bc6c"}
            strokeWidth="2.5"
            style={{
              opacity: drawn ? 1 : 0,
              transformBox: "fill-box",
              transformOrigin: "center",
              transform: drawn ? "scale(1)" : "scale(0.2)",
              transition: liveTransition
                ? "none"
                : "opacity 0.4s 1.35s var(--ease-out-soft), transform 0.55s 1.35s var(--ease-spring)",
            }}
          />

          {/* Week axis */}
          {points
            .filter((p) => p.week % 4 === 1)
            .map((p) => (
              <text
                key={`wk-${p.week}`}
                x={geometry.x(p.week)}
                y={H - 14}
                textAnchor="middle"
                className="font-mono"
                fontSize={narrow ? 11 : 13}
                fill="#fbf8f1"
                fillOpacity={p.week === marker.week ? 0.95 : 0.6}
              >
                {p.week === 1 ? "Week 1" : p.week}
              </text>
            ))}
        </svg>
      </div>

      {/* Their own figures, tucked away until wanted --------------- */}
      <details className="faq group mt-3 border-t border-paper-100/10">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 text-[14px] font-medium text-paper-100 marker:hidden hover:!text-gold-400 group-open:!text-gold-400 sm:px-7">
          Try it with your own numbers
          <span aria-hidden="true" className="relative h-3 w-3 shrink-0 text-gold-400">
            <span className="absolute left-0 top-1/2 h-px w-3 bg-current" />
            <span className="absolute left-1/2 top-0 h-3 w-px bg-current transition-transform duration-300 group-open:rotate-90" />
          </span>
        </summary>
        <div className="grid gap-x-7 gap-y-3 bg-ink-800/60 px-5 py-4 sm:grid-cols-2 sm:gap-y-4 sm:px-7">
          <Slider
            label="Customers pay in"
            value={inputs.collectionDays}
            onChange={set("collectionDays")}
            min={15}
            max={120}
            step={5}
            format={(v) => `${v} days`}
          />
          <Slider
            label="You pay suppliers in"
            value={inputs.supplierDays}
            onChange={set("supplierDays")}
            // 5, not 7: with a step of 5 the scale must pass through 30, or a
            // visitor who touches this slider could never get back to it.
            min={5}
            max={90}
            step={5}
            format={(v) => `${v} days`}
          />
          <Slider
            label="Your monthly sales"
            value={inputs.monthlySales}
            onChange={set("monthlySales")}
            min={50_000}
            max={2_000_000}
            step={10_000}
            format={(v) => compactUSD(v)}
          />
          <Slider
            label="Cash in the bank today"
            value={inputs.openingCash}
            onChange={set("openingCash")}
            min={0}
            max={500_000}
            step={5_000}
            format={(v) => compactUSD(v)}
          />
        </div>
        <p className="bg-ink-800/60 px-5 pb-4 text-[12px] leading-relaxed text-paper-300/70 sm:px-7">
          Assumes 62% direct costs, overheads at 33% of sales, 3% monthly
          growth and 5% VAT paid in week 9.
        </p>
      </details>

      <ForecastCapture inputs={inputs} low={low} />

      <p className="border-t border-paper-100/10 px-5 py-3 text-[12px] leading-relaxed text-paper-300/70 sm:px-7">
        {inputs.monthlySales === DEFAULTS.monthlySales &&
        inputs.openingCash === DEFAULTS.openingCash
          ? `Example business: ${formatUSD(DEFAULTS.monthlySales)} monthly sales, ${formatUSD(DEFAULTS.openingCash)} in the bank. `
          : ""}
        A simplified model, not financial advice.
      </p>
    </figure>
  );
}

/* ------------------------------------------------------------------ */

function Slider({
  label,
  value,
  onChange,
  min,
  max,
  step,
  format,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
}) {
  const id = useId();
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 pb-1">
        <label
          htmlFor={id}
          className="text-[13px] text-paper-300/80"
        >
          {label}
        </label>
        <span className="tabular text-[13px] font-medium text-gold-400">
          {format(value)}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="slider-input -my-3"
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */

/**
 * "Email me this forecast".
 *
 * Collapsed to a single link until asked for, so the hero stays a chart and
 * not a form. The lead is stored WITH the figures the visitor entered and the
 * gap they produced — that context is the reason this is worth more than the
 * generic diagnostic sign-up.
 */
function ForecastCapture({
  inputs,
  low,
}: {
  inputs: Inputs;
  low: ForecastPoint;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState("");
  const emailId = useId();
  const consentId = useId();
  // The form is revealed on demand, so the clock starts when it opens.
  const { elapsed, restart } = useFillTimer();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "");
    setState("sending");
    setError(null);
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "forecast",
          website: data.get("website"),
          elapsedMs: elapsed(),
          email,
          marketingConsent: data.get("consent") === "on",
          context: {
            ...inputs,
            lowWeek: low.week,
            lowCash: Math.round(low.closing),
            profitEarnedByLow: Math.round(low.earned - inputs.openingCash),
            gap: Math.round(low.earned - low.closing),
          },
        }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error ?? "Something went wrong.");
      }
      setSentTo(email);
      setState("done");
    } catch (err) {
      setState("error");
      setError(err instanceof Error ? err.message : "Something went wrong.");
    }
  }

  if (state === "done") {
    return (
      <p
        role="status"
        className="border-t border-paper-100/10 px-5 py-3.5 text-[13px] leading-relaxed text-paper-100 sm:px-7"
      >
        <span className="text-gold-400">Saved.</span> We&rsquo;ll email this
        forecast — week {low.week}, {formatUSD(Math.round(low.closing))} — to{" "}
        {sentTo}.
      </p>
    );
  }

  if (!open) {
    return (
      <div className="border-t border-paper-100/10 px-5 py-3 sm:px-7">
        <button
          type="button"
          onClick={() => {
            restart();
            setOpen(true);
          }}
          className="min-h-6 text-[14px] font-medium text-gold-400 underline decoration-gold-400/40 underline-offset-4 transition-colors hover:text-gold-200 hover:decoration-gold-200"
        >
          Email me this forecast →
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="relative border-t border-paper-100/10 px-5 py-3.5 sm:px-7"
    >
      <Honeypot />
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label
            htmlFor={emailId}
            className="block font-mono text-[11px] uppercase tracking-[0.16em] text-paper-300/70"
          >
            Your email
          </label>
          <input
            id={emailId}
            name="email"
            type="email"
            required
            autoComplete="email"
            autoFocus
            className="mt-1.5 w-full rounded-xs border border-paper-100/20 bg-ink-900/60 px-3.5 py-2.5 text-[14px] text-paper-100 placeholder:text-paper-300/40 focus:border-gold-400 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={state === "sending"}
          className="btn-gold rounded-xs bg-gold-500 px-5 py-3 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-ink-900 disabled:opacity-60"
        >
          {state === "sending" ? "Sending…" : "Send it"}
        </button>
      </div>
      {/* Consent is its own box and never pre-ticked — brief §8. Sending the
          forecast itself does not depend on it. */}
      <label htmlFor={consentId} className="mt-2.5 flex cursor-pointer items-start gap-2.5">
        <input
          id={consentId}
          name="consent"
          type="checkbox"
          className="mt-0.5 h-4 w-4 shrink-0 accent-gold-500"
        />
        <span className="text-[12px] leading-relaxed text-paper-300/70">
          Also send occasional cash-flow guidance and founding-cohort news.
          Unsubscribe any time.
        </span>
      </label>
      {state === "error" && error && (
        <p role="alert" className="mt-2 text-[13px] text-signal-low-dark">
          {error}
        </p>
      )}
    </form>
  );
}
