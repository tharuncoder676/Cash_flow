# Design notes

## Relationship to independentadvisors.ai

The brief asks to reuse the existing Cash Flow Mastery brand. Since the two
properties share an owner and an audience, Cash Flow Mastery inherits
Independent Advisors' **palette and typography** exactly, so the two read as one
family — and departs from it in **structure**, so it does not read as a copy.

### Inherited unchanged

| Token | Value | Role |
|---|---|---|
| Ink | `#050E24` `#0A1631` `#0B1E45` | Backgrounds, display text |
| Slate | `#425073` | Body text on light |
| Paper | `#FBF8F1` `#F5EFE2` `#EBE2CE` | Grounds |
| Gold | `#D4A24C` `#A87A2A` `#E8BC6C` | Accent |
| Display | Fraunces (Playfair Display fallback) | Headings, tight negative tracking |
| Body | Inter | Prose |
| Labels | JetBrains Mono, uppercase, ~0.16em tracking | Eyebrows and metadata |
| Buttons | 2px radius, uppercase, ~0.14em tracking | Carried over verbatim |

### Deliberately different

| independentadvisors.ai | Cash Flow Mastery |
|---|---|
| Single page, hash anchors (`/#services`, `/#about`) | Multi-page routes with real URLs — a course needs indexable sales and FAQ pages |
| Centred two-tone display statement as hero | Asymmetric split: copy left, a working forecast right |
| Stacked service cards | Numbered four-week spine; hairline-divided grids |
| Decorative section imagery | Data diagrams only — no photography anywhere |
| Corporate service tone | Second-person instructional tone |

## Two accessibility-driven divergences

Two values had to change from the parent brand to meet the brief's contrast
requirement (§8):

- **`gold-700` is `#7A5617`, not `#8D651F`.** The brand gold `#A87A2A` measures
  3.3–3.7:1 on the cream grounds — fine for the large display text it is used
  for on independentadvisors.ai (3:1 threshold), but failing for 10–11px
  eyebrows. Small gold text uses `gold-700` (5.8–6.5:1); large italic display
  text keeps the true brand gold.
- **`ink-300` is `#5B6788`.** The lighter original measured 3.8:1.

Verified: 788 text nodes across 9 pages, zero WCAG AA failures.

## Why there is no photography

Brief §10 rules out institutional finance imagery, stock-market visuals and
fear-based messaging — which removes almost every stock image a finance course
would normally use. Rather than substitute weaker decoration, the visual
interest comes from the subject itself:

- **`CashHero.tsx`** with **`lib/cashScene.ts`** — the opening screen. One gold
  coin turns, drops, and the rest pour in after it to build a thirteen-week
  forecast: a stack of coins for each week of cash, invoices floating above for
  profit on paper, and red coins hanging under the glass for a week that is
  overdrawn. The heights come from `lib/forecast.ts`, so it is a chart, not
  decoration. It is three.js, loaded after the page is readable; there is no
  loading screen. Reduced motion gets the finished scene, still. Data saving, no
  graphics card or a lost context gets `public/cash-hero.webp`, a render of the
  same scene (regenerate it if the scene changes).
- **`ForecastModel.tsx`** — the same model on the visitor's own four figures,
  one section further down, with the option to have the result emailed. It is
  labelled as an illustration, not advice.
- **`CashCycleDiagram.tsx`** — the operating cash cycle drawn to scale. The
  70-day gap between paying suppliers and being paid is the Week 2 lesson.

The two are numerically consistent: the forecast model's `STOCK_DAYS` and
supplier timing produce the same 70-day gap the diagram draws.

## What the brief forbids, and where that shows

- No fabricated testimonials, results or client logos — **there are none.**
- No countdown timers or scarcity devices — the capacity bar on the sales page
  shows the real number of places taken and nothing else. No urgency copy.
- No guarantees — the refund terms are stated plainly instead.
- The scope boundary (training, not CFO advice) appears on the home page, the
  sales page, the About page and the checkout — not buried in the terms.

## 3D scenes below the opening

- `lib/threeKit.ts` holds the shared coin, lights and materials, and one
  renderer that draws every scene in view. Add scenes to it; never open another
  WebGL context.
- `lib/scenes/` has the drawings: `jar`, `outcomes`, `book`, `closing`.
  `Scene3D.tsx` puts one in a box, loads it only when it is near, and shows its
  `children` instead when there is no graphics card or data saving is on.
- With reduced motion each scene is a single still picture.
- **Forecast section:** `ForecastSection.tsx` shows `CashJar`, which asks what
  the visitor would change. Set `VERSION` to `"chart"` to bring back the line
  chart with four sliders. The calculator is also behind "Use my own numbers".

## Motion

All of it lives in `globals.css`; `Motion.tsx` only marks what has arrived.

- `.rise` — first-screen entrance, pure CSS, plays on first paint.
- `data-reveal` / `data-stagger` — blocks and list rows ease in on scroll. The
  attribute is removed afterwards so the element's own hover styles apply.
- `.card-lux`, `.card-ink` — lift and draw a gold edge on hover.
- `WeekDeck` (`.deck`) — the four weeks stack like sheets on a phone. On a wide
  screen they scroll beside a ledger that turns to the week being read.
- `OutcomeArt` (`.art-*`) — the flat version of the outcome scenes.
- `PlainEnglish` (`.flip`) — finance words that turn over into plain English.
- `QuickCheck` and `Coin` — a coin turns gold for every "yes". The same coins
  count the ten diagnostic answers and the fifteen real places on the course page.
- `SessionTimes` (`.session-leaf`) — calendar leaves, with the visitor's own time.
- `.words` — section headings arrive a word at a time.
- `.rail-coin` — a coin rolls along the reading line under the header.
- `data-tilt` — cards lean toward the pointer (mouse only, see `Polish.tsx`).

Each one explains something. Anything new should do the same.

- `.gold-frame` — the slow gilt edge on Carl's portrait and the current tier.
- `.faq` — questions open and close smoothly.

With JavaScript off the page renders fully visible, and
`prefers-reduced-motion` switches every one of these off.
