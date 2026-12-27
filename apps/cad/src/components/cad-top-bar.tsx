import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { AppTopBar } from "@open8/app-shell";

import { useCommunity } from "../lib/cad";
import { env } from "../lib/env";
import { cadLogoUrl } from "../lib/branding";

interface CadTopBarProps {
  navSlot?: ReactNode;
  centerSlot?: ReactNode;
  statusSlot?: ReactNode;
}

/** The shared top bar, filled in for the CAD. */
export function CadTopBar(slots: CadTopBarProps) {
  const navigate = useNavigate();
  const community = useCommunity();

  return (
    <AppTopBar
      product="cad"
      logoUrl={cadLogoUrl}
      productUrls={{ cms: env.cmsUrl, cad: env.cadUrl, radio: env.radioUrl }}
      detail={community.data}
      onHome={() => navigate("/")}
      onSignOut={() => navigate("/login", { replace: true })}
      {...slots}
    />
  );
}
