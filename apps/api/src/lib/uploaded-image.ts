import { validationError } from "./errors";
import { optionalNullableString } from "./parse";

/** Accept only the site's own uploads: an outside image tells its host who looked at it. */
export function uploadedImage(url: string, field: string) {
  if (!/^\/images\/[\w./-]+$/.test(url) || url.includes("..")) {
    throw validationError(`${field} must be an image uploaded to this site`);
  }
  return url;
}

/** The same for a body field that can be left out, or null for no image. */
export function optionalUploadedImage(value: unknown, field: string) {
  const url = optionalNullableString(value, field, 512);
  return url && uploadedImage(url, field);
}
