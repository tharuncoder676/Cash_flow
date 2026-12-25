/* ------------------------------------------------------------------ */
/* The model                                                           */
/* ------------------------------------------------------------------ */

export const WEEKS = 13;
const WEEKS_PER_MONTH = 4.333;

export type ForecastInputs = {
  /** Monthly sales, in USD. */
  monthlySales: number;
  /** Cash in the bank the week the forecast starts. */
  openingCash: number;
  /** Days customers take to pay. */
  collectionDays: number;
  /** Days taken to pay suppliers. */
  supplierDays: number;
};

export const DEFAULTS: ForecastInputs = {
  monthlySales: 420_000,
  openingCash: 60_000,
  collectionDays: 60,
  supplierDays: 30,
};

const DIRECT_COST_RATE = 0.62;
/* Fixed cost is held as a SHARE of sales rather than an absolute figure.
   Once monthly sales became an input, a hard USD 138k of overhead turned a
   small business into a catastrophic loss-maker the moment you dragged
   revenue down — which would have been a modelling artefact, not a lesson.
   At 0.3286 the business clears roughly 5% net at every revenue, so the
   premise holds: it is profitable the whole way through. */
const FIXED_COST_RATE = 138_000 / 420_000;

/**
 * Materials and work-in-progress sit for this long before the sale they
 * serve, so cash leaves ahead of the revenue that funds it.
 */
const STOCK_DAYS = 40;

/** UAE VAT, paid quarterly — the week it lands is the week most owners feel. */
const VAT_RATE = 0.05;
export const VAT_WEEK = 9;

/** The four answers offered up front. Anything else is a slider away. */
export const PAYMENT_TERMS = [30, 45, 60, 90] as const;

/* Growth is held fixed rather than exposed: it is the figure an owner is
   least likely to know precisely. It is disclosed with the assumptions. */
const GROWTH = 3;

export type ForecastPoint = {
  week: number;
  receipts: number;
  outflows: number;
  closing: number;
  /**
   * Opening cash plus profit earned to date, on an accrual basis: what the
   * bank balance WOULD read if every invoice were paid the moment it was
   * raised. Plotted against `closing`, the gap between the two is the whole
   * subject of the course — the headline says "profitable on paper, tight
   * on cash", and until this existed the chart only drew the second half.
   */
  earned: number;
  /** Set on the week the quarterly VAT payment falls due. */
  note?: string;
};

/**
 * A deliberately simple weekly cash model: sales grow, customers pay late,
 * suppliers and payroll do not wait. It is the shape of the problem the
 * course teaches, not a substitute for a real forecast — the UI says so.
 *
 * The business is profitable throughout. Gross margin is 38% on USD 420k of
 * monthly sales, against USD 138k of fixed cost — roughly USD 22k of monthly
 * profit. Every cash problem the chart shows is a timing problem.
 */
export function runForecast({
  monthlySales,
  openingCash,
  collectionDays,
  supplierDays,
}: ForecastInputs): ForecastPoint[] {
  const baseWeeklySales = monthlySales / WEEKS_PER_MONTH;
  const weeklyGrowth = (1 + GROWTH / 100) ** (1 / WEEKS_PER_MONTH);

  // Sales for any week, including negative weeks — the trading history that
  // produces receipts inside the forecast window.
  const salesAt = (week: number) => baseWeeklySales * weeklyGrowth ** week;

  const collectionLag = collectionDays / 7;
  // Materials are paid (STOCK_DAYS - supplierDays) before the sale they serve.
  // When suppliers are paid faster than stock turns, this goes negative and
  // cash leaves the business ahead of the revenue it funds.
  const supplierLead = (STOCK_DAYS - supplierDays) / 7;
  const weeklyFixed = (monthlySales * FIXED_COST_RATE) / WEEKS_PER_MONTH;
  const quarterlyVat = monthlySales * 3 * VAT_RATE;

  const points: ForecastPoint[] = [];
  let closing = openingCash;
  let earned = openingCash;

  for (let week = 1; week <= WEEKS; week++) {
    /* ---- Cash: when the money actually moves ---- */
    const receipts = salesAt(week - collectionLag);
    const supplierPayments = salesAt(week + supplierLead) * DIRECT_COST_RATE;
    const vat = week === VAT_WEEK ? quarterlyVat : 0;
    const outflows = supplierPayments + weeklyFixed + vat;
    closing = closing + receipts - outflows;

    /* ---- Profit: when the work is done, regardless of who has paid ----
       VAT is deliberately excluded. It is collected on the government's
       behalf and was never profit, so charging it here would flatter the
       cash line's case by widening the gap with money that was never the
       owner's to begin with. */
    const revenue = salesAt(week);
    earned += revenue * (1 - DIRECT_COST_RATE) - weeklyFixed;

    points.push({
      week,
      receipts,
      outflows,
      closing,
      earned,
      note: vat > 0 ? "Quarterly VAT" : undefined,
    });
  }

  return points;
}

/** The week with the least cash. */
export const lowest = (points: ForecastPoint[]) =>
  points.reduce((a, b) => (b.closing < a.closing ? b : a));

/** The result in the form the page states it: when it runs out, how low it goes. */
export function readForecast(inputs: ForecastInputs) {
  const points = runForecast(inputs);
  return {
    points,
    low: lowest(points),
    runsOut: points.find((p) => p.closing < 0)?.week ?? null,
  };
}
