import Link from "next/link";
import { ButtonLink, Container, Eyebrow } from "./primitives";
import CashFlowMark from "./CashFlowMark";
import IndependentAdvisorsLogo from "./IndependentAdvisorsLogo";
import { DEFAULTS, readForecast } from "@/lib/forecast";
import { site, carl, contact, whatsappUrl } from "@/content/course";

const COLUMNS = [
  {
    title: "Course",
    links: [
      { href: "/course", label: "The programme" },
      { href: "/course#curriculum", label: "Curriculum" },
      { href: "/course#enrol", label: "Pricing and places" },
      { href: "/waitlist", label: "Join the waitlist" },
    ],
  },
  {
    title: "Start free",
    links: [
      { href: "/diagnostic", label: "Cash Visibility Diagnostic" },
      { href: "/faq", label: "Frequently asked questions" },
      { href: "/about", label: "About Carl" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/legal", label: "All policies & overview" },
      { href: "/legal/terms", label: "Course terms of sale" },
      { href: "/legal/refunds", label: "Refunds and cancellation" },
      { href: "/legal/privacy", label: "Privacy policy" },
      { href: "/legal/cookies", label: "Cookie notice" },
      { href: "/legal/disclaimer", label: "Training disclaimer" },
    ],
  },
];

/** The same example as the opening scene, at sixty days, in whole coins. */
const STACKS = readForecast(DEFAULTS).points.map((p) => ({
  week: p.week,
  short: p.closing < 0,
  coins: Math.max(1, Math.min(9, Math.round(Math.abs(p.closing) / 8_000))),
}));

/** The forecast from the top of the page, signing off at the bottom of it. */
function FooterForecast() {
  return (
    <div className="flex flex-col gap-8 border-b border-paper-100/20 pb-10 lg:flex-row lg:items-end lg:justify-between">
      <div>
        <p className="font-display text-[1.7rem] leading-[1.15] tracking-[-0.02em] text-balance text-paper-50 sm:text-[2.2rem]">
          See it coming{" "}
          <span className="italic text-gold-400">13 weeks out.</span>
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <ButtonLink href="/diagnostic" variant="gold" size="sm">
            Take the free diagnostic
          </ButtonLink>
          <ButtonLink href="/course" variant="onDark" size="sm">
            See the programme
          </ButtonLink>
        </div>
      </div>
      <div aria-hidden="true" className="flex items-end gap-1.5 sm:gap-2.5">
        {STACKS.map(({ week, short, coins }) => (
          <span key={week} className="flex flex-col gap-[2px]">
            {Array.from({ length: coins }, (_, i) => (
              <span
                key={i}
                className={`block h-[5px] w-[18px] rounded-[1.5px] sm:w-7 ${
                  short
                    ? "bg-signal-low-dark"
                    : "bg-gradient-to-r from-gold-600 via-gold-400 to-gold-600"
                }`}
              />
            ))}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function SiteFooter() {
  return (
    <footer className="site-footer relative bg-ink-900 text-paper-300">
      <Container className="pb-14 pt-12 sm:pb-16 sm:pt-14">
        <FooterForecast />
        <div className="mt-12 grid gap-12 lg:grid-cols-[1.4fr_2fr]">
          {/* Brand ---------------------------------------------------- */}
          <div>
            <div className="brand-lockup flex flex-wrap items-center gap-5">
              <CashFlowMark tone="dark" className="h-16 w-auto" />
              <span className="flex items-center gap-5">
                <span
                  aria-hidden="true"
                  className="block h-10 w-px bg-paper-100/20"
                />
                <IndependentAdvisorsLogo
                  className="h-9 w-auto"
                  tone="dark"
                />
              </span>
            </div>
            <p className="mt-5 max-w-sm text-pretty text-[15.5px] leading-relaxed text-paper-300">
              {site.tagline} A four-week programme for owner-led SMEs, taught by{" "}
              {carl.name}, {carl.credentials}.
            </p>
            <dl className="mt-7 space-y-3">
              <div>
                <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-paper-300">
                  Email
                </dt>
                <dd className="mt-1">
                  <a
                    href={`mailto:${contact.email}`}
                    className="-mx-1 inline-flex min-h-10 items-center px-1 text-[15px] text-gold-400 underline-offset-4 transition-colors hover:text-gold-200 hover:underline sm:min-h-0"
                  >
                    {contact.email}
                  </a>
                </dd>
              </div>

              <div>
                <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-paper-300">
                  Phone &amp; WhatsApp
                </dt>
                <dd className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <a
                    href={`tel:+${contact.phoneE164}`}
                    className="-mx-1 inline-flex min-h-10 items-center px-1 text-[15px] text-gold-400 underline-offset-4 transition-colors hover:text-gold-200 hover:underline sm:min-h-0"
                  >
                    {contact.phone}
                  </a>
                  <span aria-hidden="true" className="text-paper-300">
                    ·
                  </span>
                  <a
                    href={whatsappUrl(
                      `Hi Carl — I have a question about ${site.name}.`,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="-mx-1 inline-flex min-h-10 items-center px-1 text-[15px] text-gold-400 underline-offset-4 transition-colors hover:text-gold-200 hover:underline sm:min-h-0"
                  >
                    WhatsApp
                  </a>
                </dd>
              </div>

              <div>
                <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-paper-300">
                  Hours
                </dt>
                <dd className="mt-1 text-[15px] text-paper-300">
                  {contact.hours}
                </dd>
              </div>
            </dl>
          </div>

          {/* Link columns --------------------------------------------- */}
          <div className="grid gap-10 sm:grid-cols-3">
            {COLUMNS.map((col) => (
              <nav key={col.title} aria-label={col.title}>
                <Eyebrow tone="cream" className="mb-5">
                  {col.title}
                </Eyebrow>
                <ul className="space-y-0.5 sm:space-y-3">
                  {col.links.map((link) => (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className="-mx-1 flex min-h-10 items-center px-1 text-[15px] leading-snug text-paper-200 underline-offset-4 transition-colors hover:text-gold-400 hover:underline sm:min-h-0"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>

        {/* Baseline ---------------------------------------------------- */}
        <div className="mt-14 flex flex-col gap-4 border-t border-paper-100/20 pt-7 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px] text-paper-300">
            © {new Date().getFullYear()} {site.name}. Supplied by Independent
            Advisors FZE, Sharjah, UAE.
          </p>
          <p className="text-[13px] text-paper-300">
            A programme by{" "}
            <a
              href={site.parentBrand.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-gold-400 underline-offset-4 transition-colors hover:text-gold-200 hover:underline"
            >
              {site.parentBrand.name}
            </a>
          </p>
        </div>
      </Container>
    </footer>
  );
}
