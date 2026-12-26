const ROLES = ["BP", "McDermott", "ENEC", "Etihad Rail", "TAQA Transmission", "Dulsco"];

/** Where Carl has worked, set in type. Names only: no dates or logos implied. */
export default function CareerLine({ tone = "light" }: { tone?: "light" | "dark" }) {
  const dark = tone === "dark";
  return (
    <div className="mt-7">
      <p className={`text-[14px] ${dark ? "text-paper-300" : "text-ink-400"}`}>
        Senior finance roles at
      </p>
      <ul
        data-stagger
        className={`mt-2 flex flex-wrap gap-x-6 gap-y-1.5 font-display text-[1.25rem] sm:text-[1.45rem] ${
          dark ? "text-gold-400" : "text-ink-900"
        }`}
      >
        {ROLES.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
    </div>
  );
}
