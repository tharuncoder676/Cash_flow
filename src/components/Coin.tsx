/** A coin that turns from blank to gold. Decorative: say the state in text. */
export default function Coin({
  on,
  className = "h-9 w-9",
}: {
  on: boolean;
  className?: string;
}) {
  return (
    <span aria-hidden="true" className={`coin block shrink-0 ${className} ${on ? "is-gold" : ""}`}>
      <span className="coin-inner">
        <span className="coin-face coin-blank" />
        <span className="coin-face coin-gold">
          <svg viewBox="0 0 24 24" className="h-3/5 w-3/5" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M6 18v-4M11 18v-7M16 18V8M5 9.5 15 4m0 0-3.4.1M15 4l-1.4 3" />
          </svg>
        </span>
      </span>
    </span>
  );
}
