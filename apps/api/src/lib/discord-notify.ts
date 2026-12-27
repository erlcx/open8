import type { FastifyBaseLogger } from "fastify";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@open8/db";
import type { ApplicationResponseStatus } from "@open8/types";

import { env } from "./env";

/**
 * Outbound Discord notifications. The API owns all the decisions here — which
 * channel, what content, which roles to mention — and hands the bot a fully
 * resolved message to relay (`POST /internal/message`). The bot never reads CMS
 * domain data for notifications.
 *
 * Everything is fire-and-forget, mirroring `discord-sync.ts`: a Discord (or bot) outage must never fail a CMS
 * write.
 */

/** A ready-to-send Discord message: where it goes plus the raw REST payload. */
type OutboundMessage = ({ channelId: string } | { userId: string }) & MessagePayload;

interface MessagePayload {
  content?: string;
  embeds?: DiscordEmbed[];
  components?: unknown[];
  /** Explicit mention allowlist so embeds/content never ping beyond intent. */
  allowedMentions?: { parse: string[]; roles?: string[] };
}

interface DiscordEmbed {
  title?: string;
  description?: string;
  url?: string;
  color?: number;
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: { text: string };
  timestamp?: string;
}

/** Open8 brand-ish accent for notification embeds. */
const EMBED_COLOR = 0x5865f2;

interface CommunityRef {
  name: string;
}

type ChannelSettingKey = "announcementChannelId" | "logChannelId" | "cadLogChannelId";

/** Active connections that have the given notification channel configured. */
async function connectionTargets(key: ChannelSettingKey) {
  const connections = await db
    .select()
    .from(schema.discordConnections)
    .where(isNull(schema.discordConnections.archivedAt));

  return connections
    .filter((connection) => connection.status !== "disconnected")
    .flatMap((connection) => {
      const channelId = (connection.settings ?? {})[key];
      return typeof channelId === "string" && channelId.length > 0
        ? [{ connection, channelId }]
        : [];
    });
}

async function postToBot(message: OutboundMessage): Promise<void> {
  const response = await fetch(`${env.botServiceUrl}/internal/message`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-internal-secret": env.internalSecret
    },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(30_000)
  });
  if (!response.ok) {
    throw new Error(`Bot message relay failed with status ${response.status}`);
  }
}

/** Run a notification build+send off the request path. Never throws. */
function dispatch(
  log: FastifyBaseLogger,
  build: () => Promise<OutboundMessage[]>
): void {
  void (async () => {
    try {
      for (const message of await build()) {
        await postToBot(message);
      }
    } catch (err) {
      log.warn({ err }, "discord notification dispatch failed");
    }
  })();
}

/** Display name for an account, for "by …" lines in log embeds. */
async function accountName(accountId: string | null): Promise<string> {
  if (!accountId) {
    return "system";
  }
  const account = await db.query.platformAccounts.findFirst({
    where: eq(schema.platformAccounts.id, accountId)
  });
  return account?.displayName ?? account?.robloxUsername ?? "someone";
}

/** Crude rich-text → plain-text for embed descriptions. */
function plainText(value: string, maxLength: number): string {
  const text = value
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

// === Announcements ==========================================================

interface AnnouncementLike {
  slug: string;
  title: string;
  summary: string | null;
  body: string;
  visibility: string;
  departmentId: string | null;
  visibleRankIds: string[];
}

/**
 * Broadcast a freshly published announcement to every connection's configured
 * announcement channel, mentioning the Discord roles mapped to the targeted
 * audience (department/rank visibility). Staff-only announcements never leave
 * the CMS.
 */
export function notifyAnnouncementPublished(
  community: CommunityRef,
  announcement: AnnouncementLike,
  log: FastifyBaseLogger
): void {
  if (announcement.visibility === "staff") {
    return;
  }

  dispatch(log, async () => {
    const targets = await connectionTargets("announcementChannelId");
    if (targets.length === 0) {
      return [];
    }

    // Audience → mapped Discord roles, per connection (mappings are per server).
    const subjectFilter =
      announcement.visibility === "department" && announcement.departmentId
        ? and(
            eq(schema.discordRoleMappings.subjectType, "department"),
            eq(schema.discordRoleMappings.subjectId, announcement.departmentId)
          )
        : announcement.visibility === "rank" && announcement.visibleRankIds.length > 0
          ? and(
              eq(schema.discordRoleMappings.subjectType, "rank"),
              inArray(schema.discordRoleMappings.subjectId, announcement.visibleRankIds)
            )
          : null;

    const mappings = subjectFilter
      ? await db
          .select({
            connectionId: schema.discordRoleMappings.connectionId,
            discordRoleId: schema.discordRoleMappings.discordRoleId
          })
          .from(schema.discordRoleMappings)
          .where(subjectFilter)
      : [];

    const description =
      announcement.summary ?? (announcement.body ? plainText(announcement.body, 400) : "");

    return targets.map(({ connection, channelId }) => {
      const roleIds = [
        ...new Set(
          mappings
            .filter((mapping) => mapping.connectionId === connection.id)
            .map((mapping) => mapping.discordRoleId)
        )
      ];
      return {
        channelId,
        content: roleIds.length > 0 ? roleIds.map((id) => `<@&${id}>`).join(" ") : undefined,
        allowedMentions: { parse: [], roles: roleIds },
        embeds: [
          {
            title: announcement.title,
            description: description || undefined,
            url: `${env.cmsAppUrl}/announcements/${announcement.slug}`,
            color: EMBED_COLOR,
            footer: { text: `${community.name} • Open8` },
            timestamp: new Date().toISOString()
          }
        ]
      };
    });
  });
}

// === Log channel ============================================================

interface MemberEventInput {
  action: string;
  memberName: string;
  actorAccountId: string | null;
  reason?: string | null;
}

const MEMBER_EVENT_TITLES: Record<string, string> = {
  "member.joined": "Member joined",
  "member.invited": "Member invited",
  "member.approved": "Member approved",
  "member.suspended": "Member suspended",
  "member.removed": "Member removed",
  "member.banned": "Member banned",
  "member.restored": "Member restored"
};

/** Post a member-lifecycle event to every connection's configured log channel. */
export function notifyMemberEvent(
  community: CommunityRef,
  input: MemberEventInput,
  log: FastifyBaseLogger
): void {
  const title = MEMBER_EVENT_TITLES[input.action];
  if (!title) {
    return;
  }

  dispatch(log, async () => {
    const targets = await connectionTargets("logChannelId");
    if (targets.length === 0) {
      return [];
    }

    const actor = await accountName(input.actorAccountId);
    const lines = [`**${input.memberName}** — by ${actor}`];
    if (input.reason) {
      lines.push(`Reason: ${plainText(input.reason, 300)}`);
    }

    return targets.map(({ channelId }) => ({
      channelId,
      allowedMentions: { parse: [] },
      embeds: [
        {
          title,
          description: lines.join("\n"),
          color: EMBED_COLOR,
          footer: { text: `${community.name} • Open8` },
          timestamp: new Date().toISOString()
        }
      ]
    }));
  });
}

// === CAD log ================================================================

/** The CAD activity categories a community can toggle per connected server. */
export const cadLogCategories = ["duty", "calls", "bolos", "records"] as const;
export type CadLogCategory = (typeof cadLogCategories)[number];

/**
 * Some CAD events fire from shared action cores with no request logger in
 * scope; failures still shouldn't vanish silently.
 */
const consoleFallbackLog = {
  warn: (obj: unknown, msg?: string) => console.warn(msg ?? "discord notify failed", obj)
} as unknown as FastifyBaseLogger;

/**
 * Post a CAD event to each connection's configured CAD log channel, honoring
 * that connection's per-category toggles (`cadLogEvents`).
 */
export function notifyCadEvent(
  community: CommunityRef,
  category: CadLogCategory,
  event: { title: string; description: string; color?: number },
  log: FastifyBaseLogger = consoleFallbackLog
): void {
  dispatch(log, async () => {
    const targets = await connectionTargets("cadLogChannelId");
    const enabled = targets.filter(({ connection }) => {
      const events = (connection.settings ?? {}).cadLogEvents;
      return Array.isArray(events) && events.includes(category);
    });

    return enabled.map(({ channelId }) => ({
      channelId,
      allowedMentions: { parse: [] },
      embeds: [
        {
          title: event.title,
          description: event.description.slice(0, 3500),
          color: event.color ?? EMBED_COLOR,
          footer: { text: `${community.name} • Open8 CAD` },
          timestamp: new Date().toISOString()
        }
      ]
    }));
  });
}

// === Applications ===========================================================

interface ApplicationSubmittedInput {
  responseId: string;
  formId: string;
  formTitle: string;
  applicantName: string;
  targetDepartmentId?: string | null;
}

/**
 * Notify reviewers of a new application response in the log channel, with
 * Accept/Deny buttons the bot turns back into `/internal/discord` review calls
 * (permission-checked against the clicking user's linked membership).
 */
export function notifyApplicationSubmitted(
  community: CommunityRef,
  input: ApplicationSubmittedInput,
  log: FastifyBaseLogger
): void {
  dispatch(log, async () => {
    const targets = await connectionTargets("logChannelId");
    if (targets.length === 0) {
      return [];
    }

    const department = input.targetDepartmentId
      ? await db.query.departments.findFirst({
          where: eq(schema.departments.id, input.targetDepartmentId)
        })
      : null;
    const detail = department
      ? `**${input.applicantName}** applied to **${department.name}**.`
      : `**${input.applicantName}** applied to join the community.`;

    return targets.map(({ channelId }) => ({
      channelId,
      allowedMentions: { parse: [] },
      embeds: [
        {
          title: `New application: ${input.formTitle}`,
          description: detail,
          color: EMBED_COLOR,
          footer: { text: `${community.name} • Open8` },
          timestamp: new Date().toISOString()
        }
      ],
      components: [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 3,
              label: "Accept",
              custom_id: `open8:app:accept:${input.responseId}`
            },
            { type: 2, style: 4, label: "Deny", custom_id: `open8:app:deny:${input.responseId}` },
            {
              type: 2,
              style: 5,
              label: "Review in Open8",
              url: `${env.cmsAppUrl}/applications/${input.formId}/responses/${input.responseId}`
            }
          ]
        }
      ]
    }));
  });
}

/** What an applicant is told, by the state their application is now in. */
const APPLICANT_NEWS: Partial<Record<ApplicationResponseStatus, string>> = {
  interview: "Staff want to interview you",
  accepted: "You're in",
  denied: "Your application wasn't accepted"
};

/** Message an applicant about their application. The site shows the same news. */
export function notifyApplicant(
  community: CommunityRef,
  response: typeof schema.applicationResponses.$inferSelect,
  formTitle: string,
  log: FastifyBaseLogger
): void {
  const title = APPLICANT_NEWS[response.status];
  if (!title) return;
  notifyPerson(
    community,
    response.applicantAccountId,
    {
      title,
      text: response.applicantMessage,
      path: response.status === "accepted" ? "" : "/apply",
      about: formTitle
    },
    log
  );
}

// === One person =============================================================

/**
 * Message someone about themselves, if they linked Discord. Discord only lets the bot write
 * to people who share a server with it, so the site has to show the same news.
 */
export function notifyPerson(
  community: CommunityRef,
  accountId: string,
  /** `path` is the CMS page the title opens, and `about` names what it's about under the text. */
  news: { title: string; text?: string | null; path: string; about?: string },
  log: FastifyBaseLogger
): void {
  dispatch(log, async () => {
    const account = await db.query.platformAccounts.findFirst({
      where: eq(schema.platformAccounts.id, accountId)
    });
    if (!account?.discordUserId) return [];
    return [
      {
        userId: account.discordUserId,
        allowedMentions: { parse: [] },
        embeds: [
          {
            title: news.title,
            description: news.text ?? undefined,
            url: `${env.cmsAppUrl}${news.path}`,
            color: EMBED_COLOR,
            footer: { text: `${community.name} • ${news.about ?? "Open8"}` },
            timestamp: new Date().toISOString()
          }
        ]
      }
    ];
  });
}
