import type { FastifyRequest } from "fastify";
import type { schema } from "@open8/db";

import { findCommunity } from "./access";
import { forbidden } from "./errors";

/** Setting the CAD up and LiveKit's own callbacks work whether or not the product is on. */
const ALWAYS_ON = new Set(["/v1/cad/settings", "/v1/cad/settings/players", "/v1/radio/webhook"]);

/** Refuses everyone, the owner included, while the community has the product turned off. */
export function assertProductOn(
  community: typeof schema.community.$inferSelect,
  product: "cad" | "radio"
) {
  if (product === "cad" ? community.cadEnabled : community.radioEnabled) return;
  throw forbidden(product === "cad" ? "The CAD is turned off." : "Radio is turned off.", {
    reason: "product_off"
  });
}

/** Runs before every route, so a new CAD or Radio route is covered without opting in. */
export async function blockProductsThatAreOff(request: FastifyRequest) {
  const url = request.routeOptions.url ?? "";
  const product = /^\/v1\/(cad|radio)\//.exec(url)?.[1] as "cad" | "radio" | undefined;
  if (!product || ALWAYS_ON.has(url)) return;

  const community = await findCommunity();
  if (community) assertProductOn(community, product);
}
