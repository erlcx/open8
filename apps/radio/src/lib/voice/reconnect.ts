import { ApiError } from "../api";

/** Reconnect backoff schedule (ms) when a media connection drops unexpectedly. */
const BACKOFF = [1_000, 2_000, 4_000, 8_000];

/**
 * Whether the API said no. That's final; anything else may just be the server restarting, or
 * busy.
 */
export function isRefusal(err: unknown): err is ApiError {
  return err instanceof ApiError && err.status < 500 && err.status !== 429;
}

/** Tries again later, a little longer each time. */
export class Retry {
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  schedule(run: () => void) {
    this.cancel();
    const delay = BACKOFF[Math.min(this.attempt, BACKOFF.length - 1)];
    this.attempt += 1;
    this.timer = setTimeout(run, delay);
  }

  /** It worked, or a new connection starts from the beginning. */
  reset() {
    this.cancel();
    this.attempt = 0;
  }

  cancel() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
