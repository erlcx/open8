import { useNavigate } from "react-router-dom";
import { AppTopBar } from "@openten8/app-shell";

import { useCommunity } from "../lib/communities";
import { env } from "../lib/env";
import { cmsLogoUrl } from "../lib/branding";

/** The CMS's binding of the shared `AppTopBar`: its routes and wordmark. */
export function AppHeader() {
  const navigate = useNavigate();
  const community = useCommunity();

  return (
    <AppTopBar
      product="cms"
      logoUrl={cmsLogoUrl}
      productUrls={{ cms: env.cmsUrl, cad: env.cadUrl, radio: env.radioUrl }}
      detail={community.data}
      onHome={() => navigate("/")}
      onAccountSettings={() => navigate("/account")}
      onSignOut={() => navigate("/login", { replace: true })}
    />
  );
}
