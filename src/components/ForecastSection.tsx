import CashJar from "./CashJar";
import ForecastModel from "./ForecastModel";
import { Section, SectionHeading } from "./primitives";

/**
 * The section after the opening, in two versions.
 *
 * "jar" asks one question. "chart" is the earlier version with the line chart
 * and four sliders in full view. Change this word to switch back.
 */
const VERSION = "jar" as "jar" | "chart";

export default function ForecastSection() {
  return (
    <Section tone="sand" id="forecast" width="wide">
      {VERSION === "jar" ? <CashJar /> : <Chart />}
    </Section>
  );
}

function Chart() {
  return (
    <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-14">
      <div>
        <SectionHeading
          eyebrow="Your turn"
          title="That was an example. Now try your own business."
          lede="Move four sliders and see the week your cash gets tight. It takes about twenty seconds, and nothing you enter is saved unless you ask us to email it."
        />
        <ul className="mt-6 space-y-3" data-stagger>
          {[
            "How long your customers take to pay",
            "How quickly you pay your suppliers",
            "What you sell in a month",
            "What is in the bank today",
          ].map((item) => (
            <li key={item} className="flex gap-4">
              <span
                aria-hidden="true"
                className="mt-3 h-px w-4 shrink-0 bg-gold-600"
              />
              <span className="text-[16px] leading-relaxed text-ink-500">
                {item}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div data-reveal="up">
        <ForecastModel />
      </div>
    </div>
  );
}
