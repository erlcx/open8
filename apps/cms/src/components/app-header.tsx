import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { AppTopBar } from "@open8/app-shell";

import { useCommunity } from "../lib/communities";
import { env } from "../lib/env";
import { cmsLogoUrl } from "../lib/branding";

/** The CMS's binding of the shared `AppTopBar`: its routes, wordmark and menu button. */
export function AppHeader({ menu }: { menu?: ReactNode }) {
  const navigate = useNavigate();
  const community = useCommunity();

  return (
    <AppTopBar
      product="cms"
      logoUrl={cmsLogoUrl}
      productUrls={{ cms: env.cmsUrl, cad: env.cadUrl, radio: env.radioUrl }}
      detail={community.data}
      menuSlot={menu}
      onHome={() => navigate("/")}
      onAccountSettings={() => navigate("/account")}
      onSignOut={() => navigate("/login", { replace: true })}
    />
  );
}
