import { cohort, weeks } from "@/content/course";
import BookTurner from "./BookTurner";

const taught = weeks.filter((w) => w.slug.startsWith("week-"));

const pages = taught.map((week, i) => ({
  label: week.label,
  title: week.title,
  date: new Date(cohort.liveSession.startsAt[i]).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }),
  time: "7:00 PM GST, live with Carl",
}));

/**
 * The four weeks, beside a ledger that turns to the week being read.
 *
 * On a phone the ledger sits on top and the weeks stack like sheets. Plain sticky positioning does the stacking; a scroll-linked animation tips
 * each sheet back as the next one lands on it. Browsers without scroll-linked
 * animation still get the stack, and short screens get an ordinary list.
 */
export default function WeekDeck() {
  return (
    <div className="week-book mt-7 lg:mt-9">
      <div className="week-book-stage">
        <BookTurner pages={pages} className="h-[16rem] sm:h-[24rem] lg:h-[31rem]" />
      </div>
      <ol className="deck">
      {taught.map((week, i) => {
        const date = new Date(cohort.liveSession.startsAt[i]);
        const part = (o: Intl.DateTimeFormatOptions) =>
          date.toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
        return (
          <li key={week.slug} className="deck-slot" style={{ "--i": i } as React.CSSProperties}>
            <article className="deck-sheet grid gap-5 rounded-xs border border-ink-700/15 bg-paper-50 p-6 sm:p-8 lg:p-9">
              <div>
                <p className="font-mono text-[11.5px] uppercase tracking-[0.16em] text-gold-700">
                  {week.label}
                </p>
                <h3 className="mt-2.5 font-display text-[1.7rem] leading-[1.12] tracking-[-0.02em] text-ink-900 sm:text-[2.3rem]">
                  {week.title}
                </h3>
                <p className="mt-3.5 text-[16px] leading-relaxed text-ink-500">
                  {week.outcome}
                </p>
                <p className="mt-5 flex items-center gap-4 border-t border-ink-700/12 pt-5">
                  <span className="w-14 shrink-0 overflow-hidden rounded-xs border border-ink-700/15 bg-white text-center">
                    <span className="block bg-gold-500 py-0.5 text-[11px] font-medium text-ink-900">
                      {part({ month: "short" })}
                    </span>
                    <span className="block font-display text-[1.45rem] leading-[1.5] text-ink-900">
                      {part({ day: "numeric" })}
                    </span>
                  </span>
                  <span className="text-[15px] leading-snug text-ink-800">
                    <strong className="font-medium">Live with Carl</strong>
                    <br />
                    <span className="text-ink-400">{week.live}</span>
                  </span>
                </p>
              </div>
              <ul className="hidden sm:block" data-stagger>
                {week.lessons.map((lesson) => (
                  <li
                    key={lesson.title}
                    className="flex gap-3 border-b border-ink-700/10 py-2.5 text-[15px] leading-snug text-ink-700 last:border-b-0"
                  >
                    <Drawn kind="tick" className="mt-0.5 text-gold-700" />
                    {lesson.title}
                  </li>
                ))}
              </ul>
            </article>
          </li>
        );
      })}
      </ol>
    </div>
  );
}

/** A tick or cross that is drawn by hand as its row arrives. */
export function Drawn({
  kind,
  className = "",
}: {
  kind: "tick" | "cross";
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 18 18"
      aria-hidden="true"
      className={`drawn h-4.5 w-4.5 shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path pathLength="1" d={kind === "tick" ? "M3 9.8 7.2 14 15 4.5" : "M4 4 14 14M14 4 4 14"} />
    </svg>
  );
}
