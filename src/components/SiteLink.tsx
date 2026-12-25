import Link from "next/link";
import type { ComponentProps } from "react";

/**
 * next/link, except that payment pages get a full page load.
 *
 * /enrol carries its own strict script policy (src/proxy.ts). A client-side
 * navigation would keep the previous page's looser one in force.
 */
export default function SiteLink({
  href,
  ...rest
}: Omit<ComponentProps<"a">, "href" | "ref"> & { href: string }) {
  if (href === "/enrol" || href.startsWith("/enrol/")) {
    return <a href={href} {...rest} />;
  }
  return <Link href={href} {...rest} />;
}
