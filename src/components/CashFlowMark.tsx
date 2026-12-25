import Image from "next/image";
import { site } from "@/content/course";

/**
 * Official Cash Flow Mastery brand lockup (`CFM | CASH FLOW MASTERY`).
 *
 * Uses transparent PNG variants tailored to light paper surfaces (`tone="light"`)
 * and dark navy bands (`tone="dark"`).
 */
export default function CashFlowMark({
  className = "h-10 w-auto",
  tone = "light",
  priority = false,
}: {
  className?: string;
  tone?: "light" | "dark";
  priority?: boolean;
}) {
  const src =
    tone === "dark"
      ? "/cash-flow-mastery-logo-dark.png"
      : "/cash-flow-mastery-logo.png";

  return (
    <Image
      src={src}
      alt={site.name}
      width={349}
      height={146}
      priority={priority}
      className={`block shrink-0 object-contain ${className}`}
    />
  );
}
