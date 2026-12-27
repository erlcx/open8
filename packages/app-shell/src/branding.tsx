import { createContext, useContext, useLayoutEffect, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CommunityBranding } from "@openten8/types";
import { applyAccentColor, withImageSize } from "@openten8/ui";

import { PRODUCT_LABEL, type ProductKey } from "./products";

/** `null` means the site isn't set up; `undefined` that we don't know yet. */
type Branding = CommunityBranding | null | undefined;

/** Invalidate this after changing the community's name, logo or accent colour. */
export const brandingQueryKey = ["branding"] as const;

const STORAGE_KEY = "openten8:branding";

/** The web apps fill this through `BrandingProvider`, the desktop shell on its own. */
export const BrandingContext = createContext<Branding>(null);

export const useBranding = () => useContext(BrandingContext);

/** The last branding seen, so a page doesn't open in OpenTen8's colours and then switch. */
function readStored(): CommunityBranding | undefined {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}

async function fetchBranding(apiUrl: string) {
  const response = await fetch(`${apiUrl}/v1/branding`);
  if (!response.ok) {
    throw new Error(`Branding request failed with status ${response.status}`);
  }

  const { branding } = (await response.json()) as { branding: CommunityBranding | null };
  if (branding) localStorage.setItem(STORAGE_KEY, JSON.stringify(branding));
  else localStorage.removeItem(STORAGE_KEY);
  return branding;
}

function applyFavicon(logoUrl: string | null) {
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) return;
  link.dataset.default ??= link.href;
  link.href = logoUrl ? withImageSize(logoUrl, "thumb") : link.dataset.default;
}

/**
 * Puts the community's accent colour, name and logo on the page, signed in or not.
 * Mount inside `QueryClientProvider`; leave `product` out for the launcher.
 */
export function BrandingProvider({
  apiUrl,
  product,
  children
}: {
  apiUrl: string;
  product?: ProductKey;
  children: ReactNode;
}) {
  const query = useQuery<CommunityBranding | null>({
    queryKey: brandingQueryKey,
    queryFn: () => fetchBranding(apiUrl),
    initialData: readStored,
    // What was stored may be old, so always check.
    initialDataUpdatedAt: 0
  });
  // Unreachable, and nothing stored: fall back to OpenTen8's own brand.
  const branding = query.isError ? (query.data ?? null) : query.data;

  useLayoutEffect(() => {
    if (branding === undefined) return;
    applyAccentColor(branding?.accentColor ?? null);
    applyFavicon(branding?.logoUrl ?? null);
    document.title = pageTitle(branding, product);
  }, [branding, product]);

  return <BrandingContext.Provider value={branding}>{children}</BrandingContext.Provider>;
}

/** The product comes first because a tab cuts off the end. */
function pageTitle(branding: CommunityBranding | null, product?: ProductKey) {
  if (!branding) return product ? `OpenTen8 ${PRODUCT_LABEL[product]}` : "OpenTen8";
  return product ? `${PRODUCT_LABEL[product]} · ${branding.name}` : branding.name;
}

/** The community's logo and name, or OpenTen8's wordmark until the site is set up. */
export function Brand({ product, wordmarkUrl }: { product?: ProductKey; wordmarkUrl: string }) {
  const branding = useBranding();

  if (branding === undefined) return <span className="h-7" />;
  if (branding === null) {
    return <img src={wordmarkUrl} alt={pageTitle(null, product)} className="h-7 w-auto" />;
  }

  return (
    <span className="flex h-7 min-w-0 items-center gap-2.5 text-sm">
      {branding.logoUrl ? (
        <img
          src={withImageSize(branding.logoUrl, "thumb")}
          alt=""
          className="size-7 shrink-0 object-cover"
        />
      ) : null}
      <span className="max-w-xs truncate font-semibold tracking-heading">{branding.name}</span>
      {product ? (
        <span className="border-l border-border pl-2.5 text-muted-foreground">
          {PRODUCT_LABEL[product]}
        </span>
      ) : null}
    </span>
  );
}
