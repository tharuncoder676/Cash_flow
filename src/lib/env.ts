import { site } from "@/content/course";

/**
 * Indexing guard.
 *
 * Default is NOT indexable. A pre-launch site on a preview URL that Google
 * crawls is a real problem: it competes with the eventual live domain, and a
 * half-finished page can sit in search results for weeks after launch.
 *
 * So indexing starts only once the real domain is connected to production (or
 * `NEXT_PUBLIC_ALLOW_INDEXING` is set to "true" by hand). Every preview
 * deployment and every local build stays hidden without anyone remembering to
 * do anything.
 */
export function isIndexable(): boolean {
  if (process.env.NEXT_PUBLIC_ALLOW_INDEXING === "true") return true;
  // Carl asked for search engines to be let in once the real domain is live.
  // Vercel reports the project's public address here, so connecting the domain
  // and redeploying is the switch; the temporary vercel.app address stays out.
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "";
  return (
    process.env.VERCEL_ENV === "production" &&
    (host === site.domain || host === `www.${site.domain}`)
  );
}

/** True on client review builds — drives the visible staging banner. */
export function isPreview(): boolean {
  return !isIndexable();
}
