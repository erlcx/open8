import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * Reads a piece of view state out of the URL instead of `useState`.
 *
 * Filters, tab selection, and page number are the parts of a screen people
 * share and navigate back to. Held in component state they survive neither, and
 * a link to "the audit log filtered to bans" can't be written at all. The
 * fallback value is never written to the query string, so the default view
 * stays a clean URL.
 */
export function useSearchParamState(
  key: string,
  fallback: string,
  options: { replace?: boolean } = {}
) {
  const [params, setParams] = useSearchParams();
  const { replace = false } = options;
  const value = params.get(key) ?? fallback;

  const setValue = useCallback(
    (next: string) => {
      setParams(
        (previous) => {
          const updated = new URLSearchParams(previous);
          if (!next || next === fallback) updated.delete(key);
          else updated.set(key, next);
          return updated;
        },
        { replace }
      );
    },
    [fallback, key, replace, setParams]
  );

  return [value, setValue] as const;
}

/** {@link useSearchParamState} for a 1-indexed page number. */
export function usePageParam(key = "page") {
  const [raw, setRaw] = useSearchParamState(key, "1", { replace: true });
  const parsed = Number.parseInt(raw, 10);
  const page = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
  const setPage = useCallback((next: number) => setRaw(String(Math.max(1, next))), [setRaw]);
  return [page, setPage] as const;
}
