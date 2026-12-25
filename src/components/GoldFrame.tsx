import type { ReactNode } from "react";

/**
 * A fine gold edge with light moving slowly around it. Drawn entirely in CSS
 * (.gold-frame in globals.css), so it costs no script and stays crisp.
 */
export default function GoldFrame({ children }: { children: ReactNode }) {
  return <div className="gold-frame">{children}</div>;
}
