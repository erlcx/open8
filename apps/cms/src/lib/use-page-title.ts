import { useContext, useEffect } from "react";
import { BrandingContext } from "@open8/app-shell";

/** Names the browser tab. Detail pages leave `title` out until their data is in. */
export function usePageTitle(title: string | undefined) {
  const branding = useContext(BrandingContext);
  const site = branding ? `CMS · ${branding.name}` : "Open8 CMS";

  useEffect(() => {
    if (!title) return;
    document.title = `${title} · ${site}`;
    return () => {
      document.title = site;
    };
  }, [title, site]);
}
