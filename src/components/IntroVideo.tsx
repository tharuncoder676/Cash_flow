"use client";

import Image from "next/image";
import SiteLink from "./SiteLink";
import { useCallback, useEffect, useRef, useState } from "react";
import { carl, introVideo } from "@/content/course";

type Tone = "dark" | "light";

type IntroVideoProps = {
  /** Surface the player sits on. "dark" for ink-700 bands, "light" for paper/sand. */
  tone?: Tone;
  /** Compact variant omits the chapter descriptions so it fits cleanly in a split column. */
  compact?: boolean;
  /** Primary action offered once the video finishes. */
  endCta?: {
    href: string;
    label: string;
  };
};

/**
 * Editorial video player for Carl's 80-second programme introduction.
 *
 * - Zero video bytes download on initial page load (`preload="none"` behind a
 *   lightweight Next/Image poster frame).
 * - Clicking Play or any chapter triggers synchronous playback inside the user
 *   gesture so audio starts reliably across desktop and mobile Safari/Chrome.
 * - Includes WebVTT closed captions, interactive chapter navigation, a
 *   collapsible word-for-word transcript, and a quiet end-of-video next step.
 */
export default function IntroVideo({
  tone = "dark",
  compact = false,
  endCta = { href: "/course#enrol", label: "Join the Founding Cohort Waitlist" },
}: IntroVideoProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const pendingSeekRef = useRef<number | null>(null);

  const [started, setStarted] = useState(false);
  const [ended, setEnded] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [transcriptOpen, setTranscriptOpen] = useState(false);

  const dark = tone === "dark";

  const playFrom = useCallback((seconds?: number) => {
    const video = videoRef.current;
    setStarted(true);
    setEnded(false);

    if (!video) return;

    if (typeof seconds === "number") {
      if (video.readyState >= 1) {
        video.currentTime = seconds;
        pendingSeekRef.current = null;
      } else {
        pendingSeekRef.current = seconds;
      }
    }

    const promise = video.play();
    if (promise && typeof promise.catch === "function") {
      promise.catch(() => {
        // Browser autoplay guard or aborted load; native controls stay accessible.
      });
    }
  }, []);

  const handleLoadedMetadata = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;

    if (pendingSeekRef.current !== null) {
      video.currentTime = pendingSeekRef.current;
      pendingSeekRef.current = null;
    }

    // Ensure English captions track is available (off by default on desktop
    // until toggled, or selectable via native CC button — we keep it "hidden"
    // rather than forcing overlay on unmuted audio unless the user enables CC).
    if (video.textTracks && video.textTracks.length > 0) {
      video.textTracks[0].mode = "hidden";
    }
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onTimeUpdate = () => setCurrentTime(video.currentTime);
    const onEnded = () => setEnded(true);
    const onPlay = () => setEnded(false);

    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("ended", onEnded);
    video.addEventListener("play", onPlay);
    return () => {
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("play", onPlay);
    };
  }, []);

  // Determine active chapter from current playback position.
  let activeChapterIndex = 0;
  if (started) {
    for (let i = introVideo.chapters.length - 1; i >= 0; i--) {
      if (currentTime >= introVideo.chapters[i].time) {
        activeChapterIndex = i;
        break;
      }
    }
  }

  return (
    <div className="w-full">
      {/* Video frame --------------------------------------------------- */}
      <div
        className={`relative overflow-hidden rounded-xs border ${
          dark
            ? "border-paper-100/15 bg-ink-900 shadow-[0_28px_70px_-28px_rgba(5,14,36,0.95)]"
            : "border-ink-700/15 bg-ink-900 shadow-[0_24px_56px_-28px_rgba(5,14,36,0.45)]"
        }`}
      >
        <div className="relative aspect-[832/464] w-full bg-ink-900">
          {/* Native video element kept in DOM with preload="none" so zero bytes
              are fetched until interaction, while play() stays synchronous. */}
          <video
            ref={videoRef}
            controls={started && !ended}
            playsInline
            preload="none"
            poster={introVideo.poster}
            onLoadedMetadata={handleLoadedMetadata}
            aria-label={`Introduction to Cash Flow Mastery by ${carl.name}`}
            className={`h-full w-full object-cover transition-opacity duration-500 ${
              started ? "opacity-100" : "pointer-events-none opacity-0"
            }`}
          >
            <source src={introVideo.src} type="video/mp4" />
            <track
              kind="captions"
              src={introVideo.captions}
              srcLang="en"
              label="English captions"
            />
            Your browser does not support HTML5 video. You can read the full
            transcript below.
          </video>

          {/* Editorial poster cover before playback ---------------------- */}
          {!started && (
            <button
              type="button"
              onClick={() => playFrom(0)}
              aria-label={`Play ${introVideo.duration} programme introduction video from ${carl.name}`}
              className="group absolute inset-0 flex h-full w-full cursor-pointer flex-col justify-between text-left focus-visible:outline-offset-[-3px]"
            >
              <Image
                src={introVideo.poster}
                alt={`${carl.name} introducing Cash Flow Mastery`}
                fill
                sizes={
                  compact
                    ? "(max-width: 1024px) 100vw, 50vw"
                    : "(max-width: 1024px) 100vw, 760px"
                }
                className="object-cover object-center transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.025]"
              />

              {/* Subtle navy grade & framing scrims */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-ink-900/20 transition-opacity duration-500 group-hover:bg-ink-900/10"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-ink-900/75 to-transparent"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-ink-900/90 via-ink-900/45 to-transparent"
              />

              {/* Top bar metadata */}
              <div className="relative z-10 flex w-full items-center justify-between gap-3 p-3 sm:p-5">
                <span className="inline-flex items-center gap-2 rounded-xs border border-paper-100/15 bg-ink-900/75 px-2.5 py-1 font-mono text-[9.5px] uppercase tracking-[0.16em] text-gold-400 backdrop-blur-sm sm:px-3 sm:py-1.5 sm:text-[10px]">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-gold-400"
                  />
                  <span className="hidden sm:inline">Programme introduction ·</span>
                  {introVideo.duration}
                </span>
                <span className="rounded-xs border border-paper-100/15 bg-ink-900/75 px-2 py-1 font-mono text-[9.5px] uppercase tracking-[0.14em] text-paper-100/80 backdrop-blur-sm">
                  CC
                </span>
              </div>

              {/* Center play medallion */}
              <div className="relative z-10 flex flex-1 items-center justify-center">
                <span className="relative flex h-12 w-12 items-center justify-center rounded-full border border-gold-400/85 bg-ink-900/75 text-gold-400 shadow-[0_12px_36px_-6px_rgba(5,14,36,0.85)] backdrop-blur-md transition-all duration-300 group-hover:scale-105 group-hover:border-gold-400 group-hover:bg-gold-500 group-hover:text-ink-900 sm:h-20 sm:w-20">
                  <svg
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                    className="ml-0.5 h-5 w-5 sm:ml-1 sm:h-7 sm:w-7"
                  >
                    <path d="M7.5 5.25c0-.87.95-1.41 1.7-.97l10.2 6.08a1.12 1.12 0 0 1 0 1.94l-10.2 6.08a1.12 1.12 0 0 1-1.7-.97V5.25z" />
                  </svg>
                </span>
              </div>

              {/* Bottom presenter strip */}
              <div className="relative z-10 flex w-full items-end justify-between gap-4 px-3 pb-3 sm:px-5 sm:pb-5">
                <div>
                  <p className="font-display text-sm leading-tight text-paper-100 sm:text-lg">
                    {carl.name}
                  </p>
                  <p className="mt-1 hidden font-mono text-[10px] uppercase tracking-[0.15em] text-paper-300/80 sm:block">
                    {carl.credentials} · Founder, Independent Advisors
                  </p>
                </div>
                <span className="font-mono text-[9.5px] uppercase tracking-[0.15em] text-gold-400 transition-transform duration-300 group-hover:translate-x-0.5 sm:text-[10px]">
                  Play with sound →
                </span>
              </div>
            </button>
          )}

          {/* End-of-video overlay ---------------------------------------- */}
          {ended && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-ink-900/90 p-6 text-center backdrop-blur-sm sm:p-8">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-gold-400">
                Cash Flow Mastery · Founding Cohort
              </p>
              <p className="mt-3 max-w-md font-display text-2xl leading-snug text-paper-100 sm:text-3xl">
                See how the four weeks work in detail.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <SiteLink
                  href={endCta.href}
                  className="btn-sheen inline-flex items-center justify-center rounded-xs bg-gold-500 px-6 py-3 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-ink-900 transition-all duration-300 hover:-translate-y-0.5 hover:bg-gold-400"
                >
                  {endCta.label}
                </SiteLink>
                <button
                  type="button"
                  onClick={() => playFrom(0)}
                  className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xs border border-paper-100/25 px-5 py-3 font-mono text-[11px] uppercase tracking-[0.14em] text-paper-100 transition-colors hover:border-gold-400 hover:text-gold-400"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="h-3.5 w-3.5"
                  >
                    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                    <path d="M3 3v5h5" />
                  </svg>
                  Watch again
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Chapter jump strip -------------------------------------------- */}
      <div
        className={`mt-3 grid gap-px overflow-hidden rounded-xs border ${
          compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"
        } ${
          dark
            ? "border-paper-100/12 bg-paper-100/10"
            : "border-ink-700/12 bg-ink-700/10"
        }`}
        role="group"
        aria-label="Video chapters"
      >
        {introVideo.chapters.map((chapter, index) => {
          const isActive = started && !ended && index === activeChapterIndex;
          return (
            <button
              key={chapter.label}
              type="button"
              onClick={() => playFrom(chapter.time)}
              aria-current={isActive ? "true" : undefined}
              className={`group relative flex cursor-pointer flex-col items-start px-3.5 py-3 text-left transition-colors duration-200 ${
                dark
                  ? isActive
                    ? "bg-ink-600 text-paper-100"
                    : "bg-ink-800/80 text-paper-300/75 hover:bg-ink-600/80 hover:text-paper-100"
                  : isActive
                    ? "bg-paper-50 text-ink-900"
                    : "bg-paper-100 text-ink-400 hover:bg-paper-50 hover:text-ink-900"
              }`}
            >
              {/* Active top rule */}
              <span
                aria-hidden="true"
                className={`absolute inset-x-0 top-0 h-[2px] transition-opacity duration-300 ${
                  isActive
                    ? "bg-gold-500 opacity-100"
                    : "bg-gold-500/40 opacity-0 group-hover:opacity-100"
                }`}
              />
              <span
                className={`font-mono text-[10px] tracking-[0.15em] ${
                  isActive
                    ? dark
                      ? "text-gold-400"
                      : "text-gold-700"
                    : dark
                      ? "text-gold-500/75"
                      : "text-gold-700/80"
                }`}
              >
                {chapter.label}
              </span>
              <span
                className={`mt-1 font-display text-[14.5px] leading-snug ${
                  dark ? "text-paper-100" : "text-ink-900"
                }`}
              >
                {chapter.title}
              </span>
              {!compact && (
                <span
                  className={`mt-1 text-[12.5px] leading-relaxed ${
                    dark ? "text-paper-300/65" : "text-ink-400"
                  }`}
                >
                  {chapter.summary}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Collapsible transcript bar ------------------------------------ */}
      <div
        className={`mt-3 border-t pt-3 ${
          dark ? "border-paper-100/12" : "border-ink-700/12"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setTranscriptOpen((open) => !open)}
            aria-expanded={transcriptOpen}
            className={`inline-flex cursor-pointer items-center gap-2.5 font-mono text-[10.5px] uppercase tracking-[0.15em] transition-colors ${
              dark
                ? "text-paper-300/80 hover:text-gold-400"
                : "text-ink-400 hover:text-ink-900"
            }`}
          >
            <span
              aria-hidden="true"
              className={`relative inline-block h-2.5 w-2.5 ${
                dark ? "text-gold-400" : "text-gold-700"
              }`}
            >
              <span className="absolute left-0 top-1/2 h-px w-2.5 bg-current" />
              <span
                className={`absolute left-1/2 top-0 h-2.5 w-px bg-current transition-transform duration-300 ${
                  transcriptOpen ? "rotate-90 opacity-0" : ""
                }`}
              />
            </span>
            {transcriptOpen ? "Hide transcript" : "Read transcript"}
          </button>

          <p
            className={`font-mono text-[10px] uppercase tracking-[0.14em] ${
              dark ? "text-paper-300/55" : "text-ink-400"
            }`}
          >
            Captioned · {introVideo.duration}
          </p>
        </div>

        {transcriptOpen && (
          <div
            className={`mt-4 space-y-3 rounded-xs border p-4 text-[14.5px] leading-relaxed sm:p-5 ${
              dark
                ? "border-paper-100/12 bg-ink-900/55 text-paper-300/80"
                : "border-ink-700/12 bg-paper-50 text-ink-400"
            }`}
          >
            {introVideo.transcript.map((paragraph) => (
              <p key={paragraph.slice(0, 24)}>{paragraph}</p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
