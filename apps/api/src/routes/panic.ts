import type { FastifyBaseLogger, FastifyInstance, FastifyRequest } from "fastify";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { cadCapabilities } from "@open8/permissions";

import { getCommunityAccess, type CommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { lockMembership } from "../lib/authority";
import { requireRequestContext } from "../lib/context";
import { notifyCadEvent } from "../lib/discord-notify";
import { blocked, forbidden, notFound } from "../lib/errors";
import { clearExpiredPanics, clearMemberPanic, hasOpenPanic } from "../lib/panic";
import { requireUuid } from "../lib/parse";
import { radioStaffFlags } from "../lib/radio-access";
import { enforceEveryRoom } from "../lib/radio-enforce";
import { resolveRadioIdentity } from "../lib/radio-identity";
import { getRadioParticipant } from "../lib/radio-realtime";
import { findOwnActiveUnit, publishDispatchSnapshot } from "./cad-dispatch";

const { panicAlerts } = schema;

interface PanicParams {
  panicId: string;
}

/**
 * Panic, shared by the CAD and the radio: whoever presses it is shown to both until
 * dispatch, or they themselves, clear it.
 */
export async function registerPanicRoutes(app: FastifyInstance) {
  const expiry = setInterval(async () => {
    try {
      if (await clearExpiredPanics()) await publishDispatchSnapshot();
    } catch (err) {
      app.log.warn({ err }, "couldn't clear expired panic alerts");
    }
  }, 60_000);
  app.addHook("onClose", () => clearInterval(expiry));

  app.post("/v1/panic", async (request: FastifyRequest) => {
    const context = await requireRequestContext(request);
    const access = await getCommunityAccess(context);
    await raisePanic(access, request.log);
    return { ok: true };
  });

  /** "Help is coming", shown to whoever called. */
  app.post(
    "/v1/panic/:panicId/acknowledge",
    async (request: FastifyRequest<{ Params: PanicParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      if (!answersPanics(access)) throw forbidden();
      const alert = await findOpenAlert(request.params.panicId);

      const [answered] = await db
        .update(panicAlerts)
        .set({ acknowledgedAt: new Date(), acknowledgedByAccountId: context.account.id })
        .where(
          and(
            eq(panicAlerts.id, alert.id),
            isNull(panicAlerts.acknowledgedAt),
            isNull(panicAlerts.clearedAt)
          )
        )
        .returning();
      // Someone else was first: their name stays.
      if (answered) {
        await writeAudit(db, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "panic.acknowledged",
          objectType: "membership",
          objectId: alert.membershipId
        });
        await publishDispatchSnapshot();
      }
      return { ok: true };
    }
  );

  app.post(
    "/v1/panic/:panicId/clear",
    async (request: FastifyRequest<{ Params: PanicParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const alert = await findOpenAlert(request.params.panicId);
      if (alert.membershipId !== access.membership.id && !answersPanics(access)) throw forbidden();

      if (await clearMemberPanic(db, alert.membershipId)) {
        await writeAudit(db, {
          actorAccountId: context.account.id,
          area: "cad",
          action: "panic.cleared",
          objectType: "membership",
          objectId: alert.membershipId
        });
        await publishDispatchSnapshot();
        void enforceEveryRoom(access.community, "panic", request.log, alert.membershipId);
      }
      return { ok: true };
    }
  );
}

/** Call for help as this member, who has to be on duty or on the radio. */
export async function raisePanic(access: CommunityAccess, log: FastifyBaseLogger) {
  const { id: membershipId } = access.membership;
  const [unit, identity] = await Promise.all([
    findOwnActiveUnit(membershipId),
    resolveRadioIdentity(membershipId)
  ]);
  const channelId = getRadioParticipant(membershipId)?.channelId ?? null;
  if (!unit && !channelId) throw blocked("Go on duty or join a radio channel first.");

  const raised = await db.transaction(async (tx) => {
    const membership = await lockMembership(tx, membershipId);
    if (membership?.status !== "active") throw forbidden();
    if (await hasOpenPanic(membershipId, tx)) return null;
    // One that expired without being cleared would block the new one.
    await clearMemberPanic(tx, membershipId);
    const [alert] = await tx
      .insert(panicAlerts)
      .values({
        membershipId,
        callsign: unit?.callsign ?? identity.callsign,
        name: identity.name,
        channelId
      })
      .returning();
    await writeAudit(tx, {
      actorAccountId: access.membership.accountId,
      area: "cad",
      action: "panic.raised",
      objectType: "membership",
      objectId: membershipId
    });
    return alert;
  });
  if (!raised) return;

  await publishDispatchSnapshot();
  // They get to talk over everyone else on their channel.
  void enforceEveryRoom(access.community, "panic", log, membershipId);
  notifyCadEvent(access.community, "duty", {
    title: "Panic",
    description: `**${[raised.callsign, raised.name].filter(Boolean).join(" ")}** needs help.`,
    color: 0xed4245
  });
}

/** Whoever runs the board or looks after the radio answers panics. */
function answersPanics(access: CommunityAccess): boolean {
  const cad = cadCapabilities(access.subject);
  const radio = radioStaffFlags(access.subject);
  return (
    cad.canDispatch ||
    cad.canManageCalls ||
    cad.canManageFireEms ||
    radio.isModerator ||
    radio.isManager
  );
}

async function findOpenAlert(id: string) {
  const alert = await db.query.panicAlerts.findFirst({
    where: and(eq(panicAlerts.id, requireUuid(id, "panicId")), isNull(panicAlerts.clearedAt))
  });
  if (!alert) throw notFound("That alert was already cleared.");
  return alert;
}
