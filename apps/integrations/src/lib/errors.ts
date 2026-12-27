import type { FastifyReply } from "fastify";

export type ApiErrorCode =
  | "unauthorized"
  | "forbidden"
  | "validation_error"
  | "service_unavailable"
  | "internal_error";

const statusByCode: Record<ApiErrorCode, number> = {
  unauthorized: 401,
  forbidden: 403,
  validation_error: 400,
  service_unavailable: 503,
  internal_error: 500
};

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly statusCode: number;

  constructor(code: ApiErrorCode, message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.statusCode = statusByCode[code];
  }
}

export function sendApiError(reply: FastifyReply, error: ApiError) {
  return reply.status(error.statusCode).send({
    error: {
      code: error.code,
      message: error.message
    }
  });
}

export const unauthorized = (message = "Authentication is required") =>
  new ApiError("unauthorized", message);
export const forbidden = (message = "You do not have permission to do that") =>
  new ApiError("forbidden", message);
export const serviceUnavailable = (message = "This service is currently unavailable") =>
  new ApiError("service_unavailable", message);
export const validationError = (message = "Request validation failed") =>
  new ApiError("validation_error", message);
