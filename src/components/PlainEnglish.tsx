"use client";

import { useState } from "react";

/**
 * Finance words that turn over into plain English.
 *
 * The section says the reports arrive "in a language nobody translated", so
 * this translates four of them. Real buttons: they turn on click, tap or
 * keyboard, and the meaning is announced when they do.
 */
const TERMS = [
  { term: "Debtor days", plain: "How long your customers take to pay you." },
  { term: "Working capital", plain: "The money tied up in keeping the doors open." },
  { term: "Accounts receivable", plain: "Work you have done and not been paid for." },
  { term: "Cash conversion cycle", plain: "The days between paying out and getting paid." },
];

export default function PlainEnglish() {
  const [turned, setTurned] = useState<Record<string, boolean>>({});

  return (
    <div className="mt-10 lg:mt-14">
      <p className="text-[15px] text-ink-500">
        Here are four of those words. Turn them over.
      </p>
      <ul className="mt-4 grid grid-cols-1 gap-3 min-[430px]:grid-cols-2 lg:grid-cols-4" data-stagger>
        {TERMS.map(({ term, plain }) => {
          const on = Boolean(turned[term]);
          return (
            <li key={term}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => setTurned((t) => ({ ...t, [term]: !t[term] }))}
                className={`flip block h-28 w-full sm:h-36 text-left ${on ? "is-turned" : ""}`}
              >
                <span className="flip-inner">
                  <span
                    aria-hidden={on}
                    className="flip-face flex flex-col justify-between rounded-xs bg-ink-700 p-5 text-paper-50"
                  >
                    <span className="font-display text-[1.35rem] leading-tight">{term}</span>
                    <span className="text-[13px] text-gold-400">In plain English</span>
                  </span>
                  <span
                    aria-hidden={!on}
                    className="flip-face flip-back flex items-center rounded-xs bg-gold-400 p-5 text-[16.5px] font-medium leading-snug text-ink-900"
                  >
                    {plain}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
