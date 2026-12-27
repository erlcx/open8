import { brandAssetUrl } from "@openten8/ui";

import { env } from "./env";

export const cmsLogoUrl = brandAssetUrl(env.cdnUrl, "cms-wordmark", 390);
