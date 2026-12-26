/**
 * Four small moving drawings, one for each outcome.
 *
 * Each shows the idea instead of decorating it. The markup is the finished
 * drawing; the movement is CSS in globals.css (`.art-*`), runs only while the
 * card is on screen (`data-live`, see Motion.tsx) and is off for anyone who
 * asked for less motion.
 */

const GOLD = "var(--color-gold-400)";
const PALE = "rgba(251,248,241,0.3)";
const RED = "var(--color-signal-low-dark)";
const TEXT = {
  fill: "var(--color-paper-300)",
  fontSize: 11,
  fontFamily: "var(--font-inter)",
} as const;

/** Profit keeps rising while the cash falls. */
function ProfitAndCash() {
  const profit = [18, 26, 34, 42, 52];
  const cash = [46, 38, 28, 18, 9];
  return (
    <>
      {profit.map((h, i) => (
        <g key={i} style={{ "--i": i } as React.CSSProperties}>
          <rect className="art-grow" x={18 + i * 42} y={78 - h} width="13" height={h} fill={PALE} />
          <rect
            className="art-grow"
            x={34 + i * 42}
            y={78 - cash[i]}
            width="13"
            height={cash[i]}
            fill={i > 2 ? RED : GOLD}
          />
        </g>
      ))}
      <path d="M10 78.5H222" stroke={PALE} />
      <text x="18" y="95" {...TEXT}>Profit up</text>
      <text x="222" y="95" textAnchor="end" {...TEXT} fill={RED}>Cash down</text>
    </>
  );
}

/** Coins move along the cycle and pile up at the stage that is stuck. */
function TrappedCash() {
  return (
    <>
      <path d="M12 46H220" stroke={PALE} strokeWidth="18" strokeLinecap="round" opacity="0.5" />
      {[0, 1, 2, 3, 4].map((i) => (
        <circle
          key={i}
          className="art-flow"
          cx={146 - i * 13}
          cy="46"
          r="6"
          fill={GOLD}
          style={{ "--i": i } as React.CSSProperties}
        />
      ))}
      <rect className="art-gate" x="156" y="28" width="5" height="36" rx="2" fill={RED} />
      <text x="12" y="95" {...TEXT}>Sold</text>
      <text x="158" y="95" textAnchor="middle" {...TEXT} fill={RED}>Stuck here</text>
      <text x="222" y="20" textAnchor="end" {...TEXT}>Bank</text>
    </>
  );
}

/** The line is drawn, dips, and the low point is marked before it happens. */
function LowPoint() {
  return (
    <>
      <path d="M10 66H222" stroke={PALE} strokeDasharray="3 4" />
      <path
        className="art-line"
        pathLength="1"
        d="M10 26C44 22 62 30 88 34S128 74 152 74 190 48 222 32"
        fill="none"
        stroke={GOLD}
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <circle className="art-ping" cx="152" cy="74" r="6" fill="none" stroke={RED} strokeWidth="1.5" />
      <circle className="art-dot" cx="152" cy="74" r="4.5" fill={RED} />
      <text x="10" y="95" {...TEXT}>Today</text>
      <text x="152" y="95" textAnchor="middle" {...TEXT} fill={RED}>Week 9</text>
    </>
  );
}

/** One short meeting a week, every week. */
function WeeklyRhythm() {
  return (
    <>
      {Array.from({ length: 4 }, (_, row) =>
        Array.from({ length: 7 }, (_, col) => {
          const x = 20 + col * 30;
          const y = 12 + row * 19;
          const on = col === 1;
          return on ? (
            <g key={`${row}${col}`} className="art-tick" style={{ "--i": row } as React.CSSProperties}>
              <rect x={x} y={y} width="22" height="13" rx="2" fill={GOLD} />
              <path d={`M${x + 7} ${y + 6.5}l3 3 6-6`} fill="none" stroke="var(--color-ink-900)" strokeWidth="1.8" />
            </g>
          ) : (
            <rect key={`${row}${col}`} x={x} y={y} width="22" height="13" rx="2" fill={PALE} opacity="0.45" />
          );
        }),
      )}
      <text x="20" y="100" {...TEXT}>Same day, every week</text>
    </>
  );
}

const ART = [ProfitAndCash, TrappedCash, LowPoint, WeeklyRhythm];

export default function OutcomeArt({ index }: { index: number }) {
  const Drawing = ART[index];
  if (!Drawing) return null;
  return (
    <svg viewBox="0 0 232 104" aria-hidden="true" data-live="" className="art block w-full">
      <Drawing />
    </svg>
  );
}
