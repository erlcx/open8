import { useSyncExternalStore } from "react";
import type { IncomingCall } from "@open8/types";

const KEY = "open8.cad.911-services";
const listeners = new Set<() => void>();
let chosen = read();

function read(): readonly string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((name) => typeof name === "string") : [];
  } catch {
    return [];
  }
}

function changed() {
  listeners.forEach((listener) => listener());
}

// The board's other windows are pages of their own.
window.addEventListener("storage", (event) => {
  if (event.key !== KEY) return;
  chosen = read();
  changed();
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * Which services' 911 calls to show and sound for ("Police", "Fire", as the game names
 * them), remembered on this device. None chosen means all of them, and a call that doesn't
 * name a service always counts.
 */
export function useServiceFilter() {
  const services = useSyncExternalStore(subscribe, () => chosen);
  return {
    services,
    setServices: (next: readonly string[]) => {
      chosen = next;
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // Private windows may refuse. It still counts until the page closes.
      }
      changed();
    },
    wants: (call: IncomingCall) =>
      services.length === 0 || !call.team || services.includes(call.team)
  };
}
