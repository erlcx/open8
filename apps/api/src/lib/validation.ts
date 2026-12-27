import { validationError } from "./errors";

export interface Validator<T> {
  parse(value: unknown): T;
}

export function validateBody<T>(body: unknown, validator: Validator<T>) {
  try {
    return validator.parse(body);
  } catch (error) {
    throw validationError(
      error instanceof Error ? error.message : "Request validation failed",
      error instanceof Error ? undefined : error
    );
  }
}
