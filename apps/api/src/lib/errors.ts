import type { FastifyReply } from "fastify";

export type ApiErrorCode =
  | "unauthorized"
  | "forbidden"
  | "validation_error"
  | "not_found"
  | "conflict"
  | "blocked"
  | "rate_limited"
  | "service_unavailable"
  | "internal_error";

const statusByCode: Record<ApiErrorCode, number> = {
  unauthorized: 401,
  forbidden: 403,
  validation_error: 400,
  not_found: 404,
  conflict: 409,
  blocked: 423,
  rate_limited: 429,
  service_unavailable: 503,
  internal_error: 500
};

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly statusCode: number;
  readonly details?: unknown;

  constructor(code: ApiErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.statusCode = statusByCode[code];
    this.details = details;
  }
}

export function sendApiError(reply: FastifyReply, error: ApiError) {
  return reply.status(error.statusCode).send({
    error: {
      code: error.code,
      message: error.message,
      ...(error.details === undefined ? {} : { details: error.details })
    }
  });
}

export const unauthorized = (message = "Authentication is required") =>
  new ApiError("unauthorized", message);
/**
 * 403. `details` carries a machine-readable `reason` when the client needs to tell
 * two denials apart — notably "you're suspended from this community" versus "your
 * ranks just don't include this product", which want completely different screens.
 */
export const forbidden = (message = "You do not have permission to do that", details?: unknown) =>
  new ApiError("forbidden", message, details);
/**
 * 400: the request body/params didn't validate. The first argument is the
 * message the user actually sees — always say what is wrong and how to fix it
 * ("callsignFormat must include at least one 'N' digit slot"), never a generic
 * "Request validation failed".
 */
export const validationError = (message: string, details?: unknown) =>
  new ApiError("validation_error", message, details);
export const notFound = (message = "Resource was not found") => new ApiError("not_found", message);
export const conflict = (message = "Resource already exists") => new ApiError("conflict", message);
export const blocked = (message = "This action is blocked") => new ApiError("blocked", message);
export const rateLimited = (message = "Too many requests") =>
  new ApiError("rate_limited", message);
/** 503: a dependency the request needs isn't configured/reachable (e.g. Radio media). */
export const serviceUnavailable = (message = "This service is currently unavailable") =>
  new ApiError("service_unavailable", message);
