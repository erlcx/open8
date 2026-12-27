import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { AppTopBar } from "@openten8/app-shell";

import { useCommunity } from "../lib/cad";
import { env } from "../lib/env";
import { cadLogoUrl } from "../lib/branding";

interface CadTopBarProps {
  /** Centred workspace content (the duty widget). */
  centerSlot?: ReactNode;
  /** Live connection indicators. */
  statusSlot?: ReactNode;
}

/**
 * The CAD's binding of the shared `AppTopBar`. The centre and status slots are the
 * workspace's only mount point for the duty widget and the connection indicators, so
 * the shared bar keeps rendering them even inside the desktop shell, where the native
 * chrome owns everything else.
 */
export function CadTopBar({ centerSlot, statusSlot }: CadTopBarProps) {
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
      centerSlot={centerSlot}
      statusSlot={statusSlot}
    />
  );
}
