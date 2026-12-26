"use client";

import { useSyncExternalStore } from "react";
import { cohort } from "@/content/course";

const { startsAt, times, clockChange } = cohort.liveSession;
const noop = () => () => {};

/**
 * The four live sessions, with the time in the reader's own time zone.
 *
 * The server prints the times Carl published. Once the page is running, each
 * date also shows the visitor's local time, worked out by their browser, so
 * the US clock change before the last session is handled for them.
 */
export default function SessionTimes({
  tone = "light",
  className = "",
}: {
  tone?: "light" | "dark";
  className?: string;
}) {
  const inBrowser = useSyncExternalStore(noop, () => true, () => false);
  const dark = tone === "dark";
  const muted = dark ? "text-paper-300/90" : "text-ink-400";

  return (
    <div className={className}>
      <ol className="session-dates grid grid-cols-2 gap-3 sm:grid-cols-4">
        {startsAt.map((iso, i) => {
          const date = new Date(iso);
          const [day, month] = date
            .toLocaleDateString("en-GB", {
              day: "numeric",
              month: "short",
              timeZone: "UTC",
            })
            .split(" ");
          return (
            <li
              key={iso}
              className={`session-leaf rounded-xs border text-center ${
                dark
                  ? "border-paper-100/15 bg-ink-900/60"
                  : "border-ink-700/12 bg-paper-50"
              }`}
            >
              <p className="bg-gold-500 py-1 font-mono text-[11px] uppercase tracking-[0.12em] text-ink-900">
                Week {i + 1}
              </p>
              <time dateTime={iso} className="block px-2 pb-3 pt-2">
                <span
                  className={`block font-display text-[2rem] leading-none ${dark ? "text-paper-50" : "text-ink-900"}`}
                >
                  {day}
                </span>
                <span className={`mt-1 block text-[13px] ${muted}`}>
                  Tue, {month}
                </span>
                <span
                  className={`mt-1.5 block min-h-5 text-[13px] font-medium ${dark ? "text-gold-400" : "text-gold-800"}`}
                >
                  {inBrowser &&
                    date.toLocaleTimeString("en-US", {
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                </span>
              </time>
            </li>
          );
        })}
      </ol>
      <p className={`mt-3 text-[13.5px] leading-relaxed ${muted}`}>
        {inBrowser && "The times above are in your own time zone. "}
        {times}. {clockChange}
      </p>
    </div>
  );
}
