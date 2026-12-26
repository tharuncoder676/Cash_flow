"use client";

import { useState } from "react";
import { ButtonLink } from "./primitives";
import Coin from "./Coin";

const QUESTIONS = [
  "Do you know your current cash position without asking anyone?",
  "Can you name your slowest-paying customer from memory?",
  "Do you know what you owe suppliers in the next 30 days?",
  "Could you survive a customer paying 45 days late?",
];

/**
 * Four yes-or-no questions answered on the page. Every yes turns a coin gold,
 * so the reader sees how much of their cash is in view before they commit to
 * the full ten. Nothing is stored or sent.
 */
export default function QuickCheck() {
  const [answers, setAnswers] = useState<(boolean | null)[]>(
    QUESTIONS.map(() => null),
  );
  const yes = answers.filter((a) => a === true).length;
  const done = answers.every((a) => a !== null);

  return (
    <div className="card-lux rounded-xs border border-ink-700/12 bg-paper-50">
      <div className="flex items-center justify-between gap-4 border-b border-ink-700/10 px-5 py-4">
        <p className="text-[15px] font-medium text-ink-800" aria-live="polite">
          {done
            ? yes === 4
              ? "All four in view. The other six go deeper."
              : `${4 - yes} of 4 out of sight. Find out which matters most.`
            : "Try four of them now"}
        </p>
        <span className="flex gap-1.5">
          {answers.map((a, i) => (
            <Coin key={i} on={a === true} className="h-7 w-7 sm:h-8 sm:w-8" />
          ))}
        </span>
      </div>
      <ul className="divide-y divide-ink-700/10">
        {QUESTIONS.map((q, i) => (
          <li key={q} className="flex items-center justify-between gap-4 px-5 py-3.5">
            <span id={`quick-${i}`} className="text-[15.5px] leading-snug text-ink-800">
              {q}
            </span>
            <span role="group" aria-labelledby={`quick-${i}`} className="flex shrink-0 gap-1.5">
              {([true, false] as const).map((value) => (
                <button
                  key={String(value)}
                  type="button"
                  aria-pressed={answers[i] === value}
                  onClick={() =>
                    setAnswers((prev) => prev.map((a, k) => (k === i ? value : a)))
                  }
                  className={`h-10 w-12 rounded-xs border text-[14px] font-medium transition-colors duration-200 ${
                    answers[i] === value
                      ? value
                        ? "border-gold-600 bg-gold-400 text-ink-900"
                        : "border-ink-700 bg-ink-700 text-paper-50"
                      : "border-ink-700/25 text-ink-700 hover:border-ink-700/60"
                  }`}
                >
                  {value ? "Yes" : "No"}
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <div className="border-t border-ink-700/10 px-5 py-4">
        <ButtonLink href="/diagnostic" variant="gold" size="sm">
          Take all ten questions
        </ButtonLink>
      </div>
    </div>
  );
}
