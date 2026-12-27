import cadIcon from "./assets/cad-icon.webp";
import cmsIcon from "./assets/cms-icon.webp";
import radioIcon from "./assets/radio-icon.webp";
import wordmark from "./assets/openten8-wordmark.webp";

/**
 * The shell's own brand marks, bundled with the renderer.
 *
 * These used to be fetched from the CDN at runtime, so a CDN outage — or simply
 * being offline, which a desktop app is expected to survive — rendered the app's own
 * titlebar and product switcher as broken images. Community logos are still CDN
 * urls: those are user uploads and cannot be bundled.
 */
export const openTen8LogoUrl = wordmark;
export const productIconUrls = {
  cms: cmsIcon,
  cad: cadIcon,
  radio: radioIcon
} as const;
