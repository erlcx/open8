import { validationError } from "./errors";

/** Accept only the site's own uploads: an outside image tells its host who looked at it. */
export function uploadedImage(url: string, field: string) {
  if (!/^\/images\/[\w./-]+$/.test(url) || url.includes("..")) {
    throw validationError(`${field} must be an image uploaded to this site`);
  }
  return url;
}
