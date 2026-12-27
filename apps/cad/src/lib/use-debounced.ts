import { useEffect, useState } from "react";

/**
 * Debounce a changing value so a search fires once the operator stops typing
 * rather than on every keystroke. Used by every CAD list search so they all
 * behave the same way.
 */
export function useDebounced<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}
