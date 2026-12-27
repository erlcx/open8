import { env } from "./env";

/** Where to send someone afterwards: only ever a page of this site. */
export function normalizeReturnTo(value?: string): string {
  if (!value || !URL.canParse(value)) {
    return env.cmsAppUrl;
  }
  const url = new URL(value);
  return env.corsOrigins.includes(url.origin) ? url.toString() : env.cmsAppUrl;
}

/** The page to return to, told how it went. */
export function withResult(returnTo: string, name: string, value: string): string {
  const url = new URL(returnTo);
  url.searchParams.set(name, value);
  return url.toString();
}
