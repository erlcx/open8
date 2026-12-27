import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { AppTopBar } from "@openten8/app-shell";

import { useCommunity } from "../lib/radio";
import { env } from "../lib/env";
import { radioLogoUrl } from "../lib/branding";

interface RadioTopBarProps {
  /** Live connection/transmit status strip. */
  statusSlot?: ReactNode;
}

/** The Radio's binding of the shared `AppTopBar`. */
export function RadioTopBar({ statusSlot }: RadioTopBarProps) {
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
      statusSlot={statusSlot}
    />
  );
}
