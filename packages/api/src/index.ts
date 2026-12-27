export type ApiErrorCode =
  | "unauthorized"
  | "forbidden"
  | "validation_error"
  | "not_found"
  | "conflict"
  | "blocked"
  | "rate_limited"
  | "internal_error";

export interface ApiErrorPayload {
  error: {
    code: ApiErrorCode;
    message: string;
    details?: unknown;
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details?: unknown;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.error.message);
    this.name = "ApiError";
    this.status = status;
    this.code = payload.error.code;
    this.details = payload.error.details;
  }
}

/** Human-readable message for any thrown value, preferring real API errors. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Something went wrong. Please try again.";
}

export function isForbidden(error: unknown): boolean {
  return error instanceof ApiError && error.code === "forbidden";
}

/**
 * True when a 403 is "your ranks don't grant this product", as opposed to "you're
 * suspended/removed from this community" — the two need different screens, and the
 * API tags the former with `details.reason === "product_access"`.
 */
export function isProductAccessDenied(error: unknown): boolean {
  return isForbiddenBecause(error, "product_access");
}

/** True when the community has turned this product off for everyone. */
export function isProductOff(error: unknown): boolean {
  return isForbiddenBecause(error, "product_off");
}

function isForbiddenBecause(error: unknown, reason: string): boolean {
  return (
    error instanceof ApiError &&
    error.code === "forbidden" &&
    typeof error.details === "object" &&
    error.details !== null &&
    (error.details as { reason?: unknown }).reason === reason
  );
}

export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.code === "not_found";
}

export function isBlocked(error: unknown): boolean {
  return error instanceof ApiError && error.code === "blocked";
}

/** The API returns 503 (service_unavailable → mapped to internal_error code) when
 * LiveKit isn't configured; treat any 503 as "voice temporarily unavailable". */
export function isServiceUnavailable(error: unknown): boolean {
  return error instanceof ApiError && error.status === 503;
}

export function createApiClient(baseUrl: string) {
  const normalizedBaseUrl = baseUrl.replace(/\/$/, "");

  async function request(path: string, options?: RequestInit) {
    const response = await fetch(`${normalizedBaseUrl}${normalizePath(path)}`, options);

    if (!response.ok) {
      throw await toApiError(response);
    }

    if (response.status === 204) {
      return undefined;
    }

    return response.json();
  }

  return {
    request,
    health: () => request("/health")
  };
}

function normalizePath(path: string) {
  return path.startsWith("/") ? path : `/${path}`;
}

async function toApiError(response: Response) {
  try {
    const payload = (await response.json()) as ApiErrorPayload;
    if (payload?.error?.code && payload.error.message) {
      return new ApiError(response.status, payload);
    }
  } catch {
    // Fall through to a generic error when the server did not send JSON.
  }

  return new ApiError(response.status, {
    error: {
      code: "internal_error",
      message: `API request failed with ${response.status}`
    }
  });
}
