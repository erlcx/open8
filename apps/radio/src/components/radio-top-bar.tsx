import { useNavigate } from "react-router-dom";
import { AppTopBar } from "@open8/app-shell";

import { useCommunity } from "../lib/radio";
import { env } from "../lib/env";
import { radioLogoUrl } from "../lib/branding";

/** The Radio's binding of the shared `AppTopBar`. */
export function RadioTopBar() {
  const navigate = useNavigate();
  const community = useCommunity();

  return (
    <AppTopBar
      product="radio"
      logoUrl={radioLogoUrl}
      productUrls={{ cms: env.cmsUrl, cad: env.cadUrl, radio: env.radioUrl }}
      detail={community.data}
      onHome={() => navigate("/")}
      onSignOut={() => navigate("/login", { replace: true })}
    />
  );
}
