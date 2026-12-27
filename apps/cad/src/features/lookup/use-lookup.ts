import { useState, useSyncExternalStore } from "react";

import { canUseModule } from "../../lib/modules";
import type { CadAccess } from "../../lib/api";

/** A person or vehicle on file. `label` is their name or its plate. */
export interface LookupSubject {
  type: "person" | "vehicle";
  id: string;
  label: string;
}

/** Whether this member may look anyone up at all. */
export function canLookUp(access: CadAccess): boolean {
  return (
    access.modules.mdt &&
    (["civilians", "vehicles", "bolos", "warrants", "citations", "arrests"] as const).some((module) =>
      canUseModule(access, module)
    )
  );
}

export function useLookup() {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<LookupSubject | null>(null);
  return {
    query,
    /** What was picked from a list. Typing goes back to searching. */
    picked,
    search: (text: string) => {
      setQuery(text);
      setPicked(null);
    },
    show: (subject: LookupSubject) => {
      setQuery(subject.label);
      setPicked(subject);
    }
  };
}

export type Lookup = ReturnType<typeof useLookup>;

// --- recent lookups, for as long as the tab is open ---------------------------------

const RECENT_KEY = "open8.cad.recent-lookups";
const RECENT_LIMIT = 6;
const listeners = new Set<() => void>();
let recent = readRecent();

function readRecent(): LookupSubject[] {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(stored) ? (stored as LookupSubject[]) : [];
  } catch {
    return [];
  }
}

export function rememberLookup(subject: LookupSubject) {
  recent = [subject, ...recent.filter((entry) => entry.id !== subject.id)].slice(0, RECENT_LIMIT);
  try {
    sessionStorage.setItem(RECENT_KEY, JSON.stringify(recent));
  } catch {
    // Kept in memory only.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useRecentLookups = () => useSyncExternalStore(subscribe, () => recent);
