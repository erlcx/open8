import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { setViewAsRank } from "../../lib/api";

interface ViewAsState {
  /** The rank id being previewed as, or null when viewing as yourself. */
  rankId: string | null;
  /** Display label for the previewed rank (for the banner). */
  label: string | null;
}

interface ViewAsContextValue extends ViewAsState {
  /** Whether a "view as role" preview is currently active. */
  active: boolean;
  /** Begin previewing the community as the given rank. */
  setView: (rankId: string, label: string) => void;
  /** Return to your own view. */
  exit: () => void;
}

const ViewAsContext = createContext<ViewAsContextValue | null>(null);

const EMPTY: ViewAsState = { rankId: null, label: null };
const STORAGE_KEY = "openten8:view-as";

function readStored(): ViewAsState {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ViewAsState>;
      if (parsed && typeof parsed.rankId === "string") {
        return { rankId: parsed.rankId, label: parsed.label ?? null };
      }
    }
  } catch {
    // Ignore malformed/unavailable storage — fall back to no preview.
  }
  return EMPTY;
}

/**
 * Provides "view as role" state and keeps the API client's preview header in sync.
 * Mount it above every page: the top bar and the workspace share the community
 * query, so a page outside the provider would cache an answer for the wrong
 * identity. The lazy initializer applies any persisted preview header *during this parent's
 * render*, before child queries fire (mount effects run child-first, so an effect
 * here would be too late and the first fetch would use the wrong identity).
 */
export function ViewAsProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const [state, setState] = useState<ViewAsState>(() => {
    const stored = readStored();
    setViewAsRank(stored.rankId);
    return stored;
  });

  const apply = useCallback(
    (next: ViewAsState) => {
      setViewAsRank(next.rankId);
      if (next.rankId) {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } else {
        sessionStorage.removeItem(STORAGE_KEY);
      }
      setState(next);
      // The header changes what the server returns for the same query keys, so
      // everything has to refetch under the new identity. Invalidate rather than
      // `clear()`: clearing evicts the auth session too, which unmounts the whole
      // app behind a full-page loading state on the way in *and* on the way out.
      void queryClient.invalidateQueries();
    },
    [queryClient]
  );

  const setView = useCallback(
    (rankId: string, label: string) => apply({ rankId, label }),
    [apply]
  );
  const exit = useCallback(() => apply(EMPTY), [apply]);

  const value = useMemo<ViewAsContextValue>(
    () => ({ ...state, active: state.rankId !== null, setView, exit }),
    [state, setView, exit]
  );

  return <ViewAsContext.Provider value={value}>{children}</ViewAsContext.Provider>;
}

export function useViewAs() {
  const ctx = useContext(ViewAsContext);
  if (!ctx) {
    throw new Error("useViewAs must be used within a ViewAsProvider");
  }
  return ctx;
}
