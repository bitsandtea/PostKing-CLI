export const ROBOTS_VALUES = ["index,follow", "noindex,follow", "index,nofollow", "noindex,nofollow"] as const;

export const REDIRECT_TO_HELP =
  "Where the old URL goes: a URL or /path (301), \"none\" (plain 404), or \"gone\" (410). Omit for an automatic 301 to the closest page.";

export function validateRobots(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (!(ROBOTS_VALUES as readonly string[]).includes(value)) {
    console.error(`ERROR: --robots must be one of: ${ROBOTS_VALUES.join(" | ")}`);
    process.exit(1);
  }
  return value;
}

/** Append ?redirectTo= to a DELETE path when set. */
export function withRedirectTo(path: string, redirectTo?: string): string {
  return redirectTo ? `${path}${path.includes("?") ? "&" : "?"}redirectTo=${encodeURIComponent(redirectTo)}` : path;
}

interface RedirectInfo {
  id?: string;
  source?: string;
  target?: string | null;
  status?: number;
  origin?: string;
  suggested?: boolean;
}

export function formatRedirect(r: RedirectInfo): string {
  const target = r.status === 410 ? "(gone)" : r.target ?? "?";
  const tag = [r.origin, r.suggested ? "suggested" : null].filter(Boolean).join(", ");
  return `${r.status ?? 301} ${r.source ?? "?"} -> ${target}${tag ? ` [${tag}]` : ""} (id ${r.id ?? "?"})`;
}

/** Print the `redirect` object from an API response, if present. */
export function printRedirect(data: unknown): void {
  const r = (data as { redirect?: RedirectInfo | null } | null | undefined)?.redirect;
  if (r) console.log(`Redirect: ${formatRedirect(r)}`);
  else console.log("Redirect: none");
}
