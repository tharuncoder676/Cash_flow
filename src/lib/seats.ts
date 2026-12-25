import "server-only";
import { countEnrolments } from "./enrolments";
import { resolveSeats, type SeatState } from "./pricing";
import { describeError } from "./security";

/**
 * Seat state for rendering pages.
 *
 * When the database cannot be reached the page still renders, but `known` is
 * false and callers must not offer payment: selling without a live count could
 * oversell the cohort or charge the wrong tier. The checkout route does its
 * own count and refuses independently.
 */
export async function loadSeats(): Promise<{ seats: SeatState; known: boolean }> {
  try {
    return { seats: resolveSeats(await countEnrolments()), known: true };
  } catch (err) {
    console.error("[seats] count unavailable —", describeError(err));
    return { seats: resolveSeats(0), known: false };
  }
}
