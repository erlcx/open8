import {
  ActionRowBuilder,
  ApplicationCommandType,
  ButtonStyle,
  Client,
  ComponentType,
  ContextMenuCommandBuilder,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  REST,
  Routes,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type AutocompleteInteraction,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type GuildMember,
  type ModalSubmitInteraction,
  type PartialGuildMember,
  type User,
  type UserContextMenuCommandInteraction
} from "discord.js";

import type { ServiceReport } from "@open8/types";

import { discordConfigured, env } from "../lib/env";
import * as api from "../lib/api";
import { ApiCallError } from "../lib/api";
import { reconcileMember, type MemberSyncResult } from "../sync/reconcile";

/**
 * The interactive surface of the shared platform bot. Every command resolves
 * and acts through the API's `/internal/discord/*` routes — the acting Discord
 * user is authorized there against their linked Open8 account with the same
 * permission checks as the CMS.
 */

const commands = [
  new SlashCommandBuilder()
    .setName("verify")
    .setDescription("Link your Discord account to your Open8 community profile"),
  new SlashCommandBuilder()
    .setName("sync")
    .setDescription("Refresh Discord roles from Open8")
    .addUserOption((option) =>
      option
        .setName("member")
        .setDescription("Sync another member (requires member management)")
        .setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("whois")
    .setDescription("Look up a member's Open8 profile (staff)")
    .addUserOption((option) =>
      option.setName("member").setDescription("The Discord user to look up").setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("roster")
    .setDescription("Show a department's roster by rank (staff)")
    .addStringOption((option) =>
      option
        .setName("department")
        .setDescription("Department")
        .setRequired(true)
        .setAutocomplete(true)
    ),
  new SlashCommandBuilder()
    .setName("apply")
    .setDescription("See this community's open applications"),
  new SlashCommandBuilder()
    .setName("promote")
    .setDescription("Promote a member one rank (staff)")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addUserOption((option) =>
      option.setName("member").setDescription("The member to promote").setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName("department")
        .setDescription("Department ladder (omit for the community ladder)")
        .setRequired(false)
        .setAutocomplete(true)
    )
    .addStringOption((option) =>
      option.setName("reason").setDescription("Reason (recorded in Open8)").setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("demote")
    .setDescription("Demote a member one rank (staff)")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addUserOption((option) =>
      option.setName("member").setDescription("The member to demote").setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName("department")
        .setDescription("Department ladder (omit for the community ladder)")
        .setRequired(false)
        .setAutocomplete(true)
    )
    .addStringOption((option) =>
      option.setName("reason").setDescription("Reason (recorded in Open8)").setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("suspend")
    .setDescription("Suspend a community member (staff)")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addUserOption((option) =>
      option.setName("member").setDescription("The member to suspend").setRequired(true)
    )
    .addStringOption((option) =>
      option.setName("reason").setDescription("Reason (recorded in Open8)").setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("duty")
    .setDescription("CAD duty controls")
    .addSubcommand((sub) =>
      sub
        .setName("on")
        .setDescription("Go on duty")
        .addStringOption((option) =>
          option
            .setName("department")
            .setDescription("One of your departments")
            .setRequired(false)
            .setAutocomplete(true)
        )
        .addStringOption((option) =>
          option
            .setName("callsign")
            .setDescription("Callsign (suggested from your assignment)")
            .setRequired(false)
            .setAutocomplete(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("Set your unit's status")
        .addStringOption((option) =>
          option
            .setName("status")
            .setDescription("New status")
            .setRequired(true)
            .setAutocomplete(true)
        )
        .addStringOption((option) =>
          option.setName("note").setDescription("Optional note").setRequired(false)
        )
    )
    .addSubcommand((sub) => sub.setName("off").setDescription("Go off duty")),
  new SlashCommandBuilder()
    .setName("units")
    .setDescription("Show the active CAD units board"),
  new SlashCommandBuilder()
    .setName("character")
    .setDescription("Civilian characters")
    .addSubcommand((sub) =>
      sub.setName("create").setDescription("Register a new character of yours")
    ),
  new SlashCommandBuilder()
    .setName("vehicle")
    .setDescription("Civilian vehicles")
    .addSubcommand((sub) =>
      sub
        .setName("register")
        .setDescription("Register a vehicle on one of your characters")
        .addStringOption((option) =>
          option
            .setName("character")
            .setDescription("Your character (defaults to your only one)")
            .setRequired(false)
            .setAutocomplete(true)
        )
    ),
  new SlashCommandBuilder()
    .setName("record")
    .setDescription("Civilian records (staff)")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((sub) =>
      sub
        .setName("file")
        .setDescription("File a record against a character")
        .addStringOption((option) =>
          option
            .setName("type")
            .setDescription("Record type")
            .setRequired(true)
            .addChoices(
              { name: "Citation", value: "citation" },
              { name: "Warrant", value: "warrant" },
              { name: "Arrest", value: "arrest" }
            )
        )
        .addStringOption((option) =>
          option
            .setName("character")
            .setDescription("Character")
            .setRequired(true)
            .setAutocomplete(true)
        )
    )
].map((command) => command.setDMPermission(false).toJSON());

// Right-click a member → these actions, no typing. Same API authorization as
// the slash commands; the Discord-side default only hides them from members.
const contextMenuCommands = [
  new ContextMenuCommandBuilder().setName("Whois").setType(ApplicationCommandType.User),
  new ContextMenuCommandBuilder().setName("Sync roles").setType(ApplicationCommandType.User),
  new ContextMenuCommandBuilder()
    .setName("Promote")
    .setType(ApplicationCommandType.User)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
  new ContextMenuCommandBuilder()
    .setName("Demote")
    .setType(ApplicationCommandType.User)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
].map((command) => command.setDMPermission(false).toJSON());

const EMBED_COLOR = 0x5865f2;

interface Logger {
  info: (msg: string) => void;
  error: (err: unknown, msg: string) => void;
}

let client: Client | null = null;
/** Why the bot isn't connected, once Discord has said. */
let problem: string | null = null;

/**
 * Start the gateway connection and register slash commands. No-op when Discord
 * isn't configured, so the service still boots (and serves internal REST routes)
 * in environments without a bot token.
 */
export async function startGateway(log: Logger): Promise<void> {
  if (!discordConfigured || client) {
    return;
  }

  client = new Client({
    // GuildMembers is a privileged intent — enable "Server Members Intent" in the
    // Discord developer portal or the gateway login is rejected.
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers]
  });

  // Without a listener, an error event would end the process.
  client.on(Events.Error, (err) => log.error(err, "Discord gateway error"));

  client.on(Events.ShardDisconnect, ({ code }) => {
    problem = closeCodeProblems[code] ?? "The connection to Discord closed.";
  });

  client.once(Events.ClientReady, async (ready) => {
    log.info(`Discord gateway ready as ${ready.user.tag}`);
    try {
      const rest = new REST({ version: "10" }).setToken(env.discordBotToken);
      await rest.put(Routes.applicationCommands(env.discordClientId), {
        body: [...commands, ...contextMenuCommands]
      });
    } catch (err) {
      log.error(err, "Failed to register slash commands");
    }
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    // Autocomplete has its own fail-soft path: errors become an empty list.
    if (interaction.isAutocomplete()) {
      try {
        await handleAutocomplete(interaction);
      } catch {
        await interaction.respond([]).catch(() => undefined);
      }
      return;
    }
    try {
      if (interaction.isChatInputCommand()) {
        await handleCommand(interaction);
      } else if (interaction.isUserContextMenuCommand()) {
        await handleUserContextMenu(interaction);
      } else if (interaction.isButton() && interaction.customId.startsWith("open8:app:")) {
        await handleApplicationReviewButton(interaction);
      } else if (interaction.isModalSubmit() && interaction.customId.startsWith("open8:qc:")) {
        await handleQuickCreateSubmit(interaction);
      }
    } catch (err) {
      if (err instanceof ApiCallError) {
        await replyOrFollowUp(interaction, err.message);
        return;
      }
      const name = interaction.isChatInputCommand()
        ? `/${interaction.commandName}`
        : "interaction";
      log.error(err, `Failed to handle ${name}`);
      await replyOrFollowUp(interaction, "Something went wrong. Please try again later.");
    }
  });

  // A linked member joining a connected server gets their roles immediately.
  client.on(Events.GuildMemberAdd, async (member) => {
    try {
      await autoSync(member.guild.id, member.id);
    } catch (err) {
      log.error(err, "guild-member-add sync failed");
    }
  });

  // Drift correction: if someone hand-edits roles the mappings own, re-assert
  // them. Reconcile is idempotent, so our own writes converge in one pass.
  client.on(Events.GuildMemberUpdate, (oldMember, newMember) => {
    if (newMember.user.bot || !rolesChanged(oldMember, newMember)) {
      return;
    }
    syncAfterUpdate(newMember.guild.id, newMember.id, log);
  });

  try {
    await client.login(env.discordBotToken);
  } catch (err) {
    log.error(err, "Could not connect to Discord");
    client = null;
    const setupProblem = setupProblemOf(err);
    problem = setupProblem ?? "Can't connect to Discord. Trying again every minute.";
    // A wrong token or a missing intent stays wrong until someone fixes it.
    if (!setupProblem) setTimeout(() => void startGateway(log), RETRY_MS);
  }
}

export async function stopGateway(): Promise<void> {
  await client?.destroy();
}

const RETRY_MS = 60_000;
const BAD_TOKEN = "Discord rejected DISCORD_BOT_TOKEN. Fix it, then restart the bot.";
const MISSING_INTENT =
  "Turn on Server Members Intent for the bot in the Discord developer portal, then restart it.";

/** The gateway close codes Discord sends for good, until the setup changes. */
const closeCodeProblems: Record<number, string> = { 4004: BAD_TOKEN, 4014: MISSING_INTENT };

function setupProblemOf(err: unknown): string | null {
  const { code, message } = err as { code?: unknown; message?: string };
  if (code === "TokenInvalid" || message === "Authentication failed") return BAD_TOKEN;
  if (message === "Used disallowed intents") return MISSING_INTENT;
  return null;
}

/** For the CMS status page. */
export function gatewayReport(): ServiceReport {
  const missing = [
    ...(env.discordClientId ? [] : ["DISCORD_CLIENT_ID"]),
    ...(env.discordBotToken ? [] : ["DISCORD_BOT_TOKEN"])
  ];
  if (missing.length > 0 || client?.isReady()) return { missing, problem: null };
  return { missing, problem: problem ?? "Still connecting to Discord." };
}

// === auto-sync from gateway events ==========================================

/** Per-member cooldown, because our own role changes raise update events too. */
const recentSyncs = new Map<string, number>();
const SYNC_COOLDOWN_MS = 15_000;
const waitingSyncs = new Set<string>();

/** Sync now, or once the cooldown is over so that a change in the meantime isn't missed. */
function syncAfterUpdate(guildId: string, userId: string, log: Logger): void {
  const key = `${guildId}:${userId}`;
  if (waitingSyncs.has(key)) return;
  waitingSyncs.add(key);
  const wait = (recentSyncs.get(key) ?? 0) + SYNC_COOLDOWN_MS - Date.now();
  setTimeout(() => {
    waitingSyncs.delete(key);
    autoSync(guildId, userId).catch((err) => log.error(err, "guild-member-update sync failed"));
  }, Math.max(0, wait));
}

function rememberSync(key: string): void {
  const now = Date.now();
  recentSyncs.set(key, now);
  // Keep the map from growing unbounded.
  if (recentSyncs.size > 10_000) {
    for (const [k, t] of recentSyncs) {
      if (now - t > SYNC_COOLDOWN_MS) recentSyncs.delete(k);
    }
  }
}

function rolesChanged(
  oldMember: GuildMember | PartialGuildMember,
  newMember: GuildMember
): boolean {
  // A partial old member can't be compared — err on the side of syncing.
  if (oldMember.partial) {
    return true;
  }
  const before = oldMember.roles.cache;
  const after = newMember.roles.cache;
  if (before.size !== after.size) {
    return true;
  }
  return !before.every((_, id) => after.has(id));
}

async function autoSync(guildId: string, discordUserId: string): Promise<void> {
  let resolved: api.ResolvedMember;
  try {
    resolved = await api.resolveMember(guildId, discordUserId);
  } catch (err) {
    // Guild not connected or user not linked — nothing to sync.
    if (err instanceof ApiCallError && (err.code === "not_found" || err.code === "forbidden")) {
      return;
    }
    throw err;
  }
  rememberSync(`${guildId}:${discordUserId}`);
  await reconcileMember(resolved.membershipId);
}

// === slash commands =========================================================

async function handleCommand(interaction: ChatInputCommandInteraction) {
  switch (interaction.commandName) {
    case "verify":
      return handleVerify(interaction);
    case "sync":
      return handleSync(interaction);
    case "whois":
      return handleWhois(interaction);
    case "roster":
      return handleRoster(interaction);
    case "apply":
      return handleApply(interaction);
    case "promote":
      return handleRankStep(interaction, "promote");
    case "demote":
      return handleRankStep(interaction, "demote");
    case "suspend":
      return handleSuspend(interaction);
    case "duty":
      return handleDuty(interaction);
    case "units":
      return handleUnits(interaction);
    case "character":
      return handleQuickCreateCommand(interaction, "character");
    case "vehicle":
      return handleQuickCreateCommand(interaction, "vehicle");
    case "record":
      return handleQuickCreateCommand(
        interaction,
        interaction.options.getString("type", true) as api.QuickCreateKind
      );
  }
}

/** A command-shaped interaction: slash or user context menu. */
type CommandLike = ChatInputCommandInteraction | UserContextMenuCommandInteraction;

async function handleUserContextMenu(interaction: UserContextMenuCommandInteraction) {
  const guildId = await requireGuild(interaction);
  if (!guildId) return;
  const target = interaction.targetUser;

  switch (interaction.commandName) {
    case "Whois":
      return whoisReply(interaction, guildId, target.id);
    case "Sync roles":
      return syncReply(interaction, guildId, target);
    case "Promote":
      return rankStepReply(interaction, guildId, "promote", target.id);
    case "Demote":
      return rankStepReply(interaction, guildId, "demote", target.id);
  }
}

/** The guild id, or reply-and-null for DMs (commands are guild-only anyway). */
async function requireGuild(interaction: CommandLike): Promise<string | null> {
  if (!interaction.guildId) {
    await interaction.reply({
      content: "Run this command inside a server connected to Open8.",
      flags: MessageFlags.Ephemeral
    });
    return null;
  }
  return interaction.guildId;
}

async function handleVerify(interaction: ChatInputCommandInteraction) {
  await interaction.reply({
    embeds: [
      new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle("Link your Discord to Open8")
        .setDescription(
          "Connect your Discord account on your Open8 account page, then run `/sync` " +
            "to pick up your roles."
        )
    ],
    components: [
      {
        type: ComponentType.ActionRow,
        components: [
          {
            type: ComponentType.Button,
            style: ButtonStyle.Link,
            label: "Open account settings",
            url: `${env.cmsAppUrl}/account`
          }
        ]
      }
    ],
    flags: MessageFlags.Ephemeral
  });
}

function summarizeSync(results: MemberSyncResult[]): string {
  const failed = results.find((r) => r.status === "error");
  const synced = results.some((r) => r.status === "ok");
  return failed
    ? `Sync failed: ${failed.error ?? "unknown error"}.`
    : synced
      ? "Roles synced."
      : `Nothing to sync: ${results[0]?.detail ?? "skipped"}.`;
}

async function handleSync(interaction: ChatInputCommandInteraction) {
  const guildId = await requireGuild(interaction);
  if (!guildId) return;
  return syncReply(interaction, guildId, interaction.options.getUser("member"));
}

async function syncReply(interaction: CommandLike, guildId: string, target: User | null) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (target && target.id !== interaction.user.id) {
    const resolved = await api.resolveSyncTarget(guildId, interaction.user.id, target.id);
    const results = await reconcileMember(resolved.membershipId);
    await interaction.editReply({
      content: `**${resolved.memberName}** — ${summarizeSync(results)}`
    });
    return;
  }

  let resolved: api.ResolvedMember;
  try {
    resolved = await api.resolveMember(guildId, interaction.user.id);
  } catch (err) {
    if (err instanceof ApiCallError && err.code === "not_found") {
      await interaction.editReply({
        content:
          "Your Discord isn't linked to a member of this community yet. " +
          `Use **Connect Discord** on your Open8 account page first:\n${env.cmsAppUrl}/account`
      });
      return;
    }
    throw err;
  }
  const results = await reconcileMember(resolved.membershipId);
  await interaction.editReply({ content: summarizeSync(results) });
}

async function handleWhois(interaction: ChatInputCommandInteraction) {
  const guildId = await requireGuild(interaction);
  if (!guildId) return;
  return whoisReply(interaction, guildId, interaction.options.getUser("member", true).id);
}

async function whoisReply(interaction: CommandLike, guildId: string, targetId: string) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const profile = await api.whois(guildId, interaction.user.id, targetId);

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR)
    .setTitle(profile.memberName)
    .setURL(profile.profileUrl)
    .addFields(
      { name: "Status", value: profile.status, inline: true },
      { name: "Roblox", value: profile.robloxUsername ?? "—", inline: true },
      { name: "Community rank", value: profile.communityRank ?? "—", inline: true }
    );
  if (profile.departments.length > 0) {
    embed.addFields({
      name: "Departments",
      value: profile.departments
        .map((department) =>
          department.rank ? `${department.name} — ${department.rank}` : department.name
        )
        .join("\n")
        .slice(0, 1024)
    });
  }
  if (profile.joinedAt) {
    embed.setFooter({ text: `Joined ${new Date(profile.joinedAt).toLocaleDateString("en-US")}` });
  }

  await interaction.editReply({ embeds: [embed] });
}

async function handleRoster(interaction: ChatInputCommandInteraction) {
  const guildId = await requireGuild(interaction);
  if (!guildId) return;
  const department = interaction.options.getString("department", true);

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const result = await api.roster(guildId, interaction.user.id, department);

  const embed = new EmbedBuilder().setColor(EMBED_COLOR).setTitle(`${result.departmentName} roster`);
  let total = 0;
  for (const rank of result.ranks) {
    if (rank.members.length === 0) continue;
    total += rank.members.length;
    embed.addFields({
      name: `${rank.name} (${rank.members.length})`,
      value: rank.members.join("\n").slice(0, 1024)
    });
  }
  if (result.unranked.length > 0) {
    total += result.unranked.length;
    embed.addFields({
      name: `Unranked (${result.unranked.length})`,
      value: result.unranked.join("\n").slice(0, 1024)
    });
  }
  if (total === 0) {
    embed.setDescription("No active members in this department yet.");
  } else {
    embed.setFooter({ text: `${total} member${total === 1 ? "" : "s"}` });
  }

  await interaction.editReply({ embeds: [embed] });
}

async function handleApply(interaction: ChatInputCommandInteraction) {
  const guildId = await requireGuild(interaction);
  if (!guildId) return;

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const result = await api.openApplications(guildId);

  if (result.forms.length === 0) {
    await interaction.editReply({
      content: `**${result.communityName}** has no open applications right now.`
    });
    return;
  }

  const lines = result.forms.map((form) => {
    const scope = form.department ?? "Community";
    return `**[${form.title}](${form.url})** — ${scope}`;
  });
  await interaction.editReply({
    embeds: [
      new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle(`Open applications — ${result.communityName}`)
        .setDescription(lines.join("\n").slice(0, 4000))
    ]
  });
}

async function handleRankStep(
  interaction: ChatInputCommandInteraction,
  direction: "promote" | "demote"
) {
  const guildId = await requireGuild(interaction);
  if (!guildId) return;
  return rankStepReply(
    interaction,
    guildId,
    direction,
    interaction.options.getUser("member", true).id,
    interaction.options.getString("department") ?? undefined,
    interaction.options.getString("reason") ?? undefined
  );
}

async function rankStepReply(
  interaction: CommandLike,
  guildId: string,
  direction: "promote" | "demote",
  targetId: string,
  department?: string,
  reason?: string
) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const result = await api.rankStep({
    guildId,
    actorDiscordUserId: interaction.user.id,
    targetDiscordUserId: targetId,
    direction,
    department,
    reason
  });

  const ladder = result.departmentName ?? "the community ladder";
  const content = result.removed
    ? `**${result.memberName}** was demoted off ${ladder} (removed **${result.previousRankName}**).`
    : direction === "promote"
      ? `**${result.memberName}** was promoted to **${result.rankName}** on ${ladder}.`
      : `**${result.memberName}** was demoted to **${result.rankName}** on ${ladder}.`;
  await interaction.editReply({ content });
}

async function handleSuspend(interaction: ChatInputCommandInteraction) {
  const guildId = await requireGuild(interaction);
  if (!guildId) return;
  const target = interaction.options.getUser("member", true);

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const result = await api.suspendMember({
    guildId,
    actorDiscordUserId: interaction.user.id,
    targetDiscordUserId: target.id,
    reason: interaction.options.getString("reason") ?? undefined
  });
  await interaction.editReply({
    content: `**${result.memberName}** has been suspended. Their synced roles will be removed.`
  });
}

// === autocomplete ===========================================================

/** Which autocomplete source feeds each command/option pair. */
function autocompleteKind(
  commandName: string,
  optionName: string
): api.AutocompleteKind | null {
  if (commandName === "duty" && optionName === "department") return "duty-department";
  if (commandName === "duty" && optionName === "callsign") return "duty-callsign";
  if (commandName === "duty" && optionName === "status") return "duty-status";
  if (["roster", "promote", "demote"].includes(commandName) && optionName === "department") {
    return "department";
  }
  if (commandName === "vehicle" && optionName === "character") return "own-character";
  if (commandName === "record" && optionName === "character") return "character";
  return null;
}

async function handleAutocomplete(interaction: AutocompleteInteraction) {
  const focused = interaction.options.getFocused(true);
  const kind = interaction.guildId ? autocompleteKind(interaction.commandName, focused.name) : null;
  if (!kind || !interaction.guildId) {
    await interaction.respond([]);
    return;
  }

  const result = await api.autocomplete({
    guildId: interaction.guildId,
    actorDiscordUserId: interaction.user.id,
    kind,
    query: String(focused.value ?? ""),
    // The callsign suggestion narrows to the department already picked.
    department:
      kind === "duty-callsign"
        ? interaction.options.getString("department") ?? undefined
        : undefined
  });

  await interaction.respond(
    result.options
      .slice(0, 25)
      .map((option) => ({ name: option.name.slice(0, 100), value: option.value.slice(0, 100) }))
  );
}

// === CAD: duty + units ======================================================

async function handleDuty(interaction: ChatInputCommandInteraction) {
  const guildId = await requireGuild(interaction);
  if (!guildId) return;
  const sub = interaction.options.getSubcommand();

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (sub === "on") {
    const result = await api.dutyOn({
      guildId,
      actorDiscordUserId: interaction.user.id,
      department: interaction.options.getString("department") ?? undefined,
      callsign: interaction.options.getString("callsign") ?? undefined
    });
    const unitName = result.callsign ? `**${result.callsign}**` : "your unit";
    const where = result.departmentName ? ` with **${result.departmentName}**` : "";
    await interaction.editReply({
      content: `You're on duty${where} as ${unitName} — status **${result.statusName}**.`
    });
    return;
  }

  if (sub === "status") {
    const result = await api.dutyStatus({
      guildId,
      actorDiscordUserId: interaction.user.id,
      status: interaction.options.getString("status", true),
      note: interaction.options.getString("note") ?? undefined
    });
    await interaction.editReply({
      content: `Status set to **${result.statusName}**.`
    });
    return;
  }

  await api.dutyOff(guildId, interaction.user.id);
  await interaction.editReply({ content: "You're off duty." });
}

async function handleUnits(interaction: ChatInputCommandInteraction) {
  const guildId = await requireGuild(interaction);
  if (!guildId) return;

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const board = await api.unitsBoard(guildId, interaction.user.id);

  if (board.units.length === 0) {
    await interaction.editReply({ content: "No units are on duty right now." });
    return;
  }

  const lines = board.units.map((unit) => {
    const name = unit.callsign ? `**${unit.callsign}** ${unit.memberName}` : `**${unit.memberName}**`;
    const dept = unit.departmentName ? ` · ${unit.departmentName}` : "";
    const call = unit.assignedCallNumber ? ` · call #${unit.assignedCallNumber}` : "";
    return `${name}${dept} — ${unit.statusName}${call}`;
  });

  await interaction.editReply({
    embeds: [
      new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle(`Active units — ${board.communityName}`)
        .setDescription(lines.join("\n").slice(0, 4000))
        .setFooter({ text: `${board.units.length} unit${board.units.length === 1 ? "" : "s"}` })
    ]
  });
}

// === quick create (schema-driven modals) ====================================

const QC_TITLES: Record<api.QuickCreateKind, string> = {
  character: "New character",
  vehicle: "Register vehicle",
  citation: "File citation",
  warrant: "File warrant",
  arrest: "File arrest record"
};

/**
 * Slash entry for /character create, /vehicle register, /record file: fetch the
 * community's field schema, then open a modal. showModal must be the FIRST
 * response, so no deferral here — the schema fetch has to fit the 3s window.
 */
async function handleQuickCreateCommand(
  interaction: ChatInputCommandInteraction,
  kind: api.QuickCreateKind
) {
  const guildId = await requireGuild(interaction);
  if (!guildId) return;

  const schema = await api.quickCreateSchema({
    guildId,
    actorDiscordUserId: interaction.user.id,
    kind,
    character: interaction.options.getString("character") ?? undefined
  });

  const title = schema.characterName
    ? `${QC_TITLES[kind]} — ${schema.characterName}`.slice(0, 45)
    : QC_TITLES[kind];
  const modal = new ModalBuilder()
    // open8:qc:<kind>:<characterId|->:<omitted-field-count>
    .setCustomId(`open8:qc:${kind}:${schema.characterId ?? "-"}:${schema.omitted}`)
    .setTitle(title);

  const rows: ActionRowBuilder<TextInputBuilder>[] = [];
  if (kind === "character") {
    rows.push(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("core:name")
          .setLabel("Full name")
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(120)
      )
    );
  } else if (kind === "vehicle") {
    rows.push(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("core:plate")
          .setLabel("Plate")
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(20)
      )
    );
  }

  for (const field of schema.fields) {
    const input = new TextInputBuilder()
      .setCustomId(`f:${field.key}`)
      .setLabel(field.label)
      .setStyle(field.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setRequired(field.required)
      .setMaxLength(field.paragraph ? 1000 : 200);
    if (field.placeholder) {
      input.setPlaceholder(field.placeholder.slice(0, 100));
    }
    rows.push(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
  }

  modal.addComponents(...rows.slice(0, 5));
  await interaction.showModal(modal);
}

async function handleQuickCreateSubmit(interaction: ModalSubmitInteraction) {
  if (!interaction.guildId) return;
  // open8:qc:<kind>:<characterId|->:<omitted>
  const [, , kind, characterId, omittedRaw] = interaction.customId.split(":");
  const omitted = Number(omittedRaw) || 0;

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const values: Record<string, string> = {};
  let name: string | undefined;
  let plate: string | undefined;
  for (const [id, component] of interaction.fields.fields) {
    const value = "value" in component && typeof component.value === "string" ? component.value : "";
    if (id === "core:name") name = value;
    else if (id === "core:plate") plate = value;
    else if (id.startsWith("f:")) values[id.slice(2)] = value;
  }

  const result = await api.quickCreate({
    guildId: interaction.guildId,
    actorDiscordUserId: interaction.user.id,
    kind: kind as api.QuickCreateKind,
    characterId: characterId === "-" ? undefined : characterId,
    name,
    plate,
    values
  });

  const extra =
    omitted > 0
      ? `\n${omitted} more field${omitted === 1 ? "" : "s"} can be filled in Open8.`
      : "";
  await interaction.editReply({
    content: `Created **${result.label}** — ${result.url}${extra}`
  });
}

// === application review buttons =============================================

async function handleApplicationReviewButton(interaction: ButtonInteraction) {
  if (!interaction.guildId) {
    return;
  }
  // customId: open8:app:<accept|deny>:<responseId>
  const [, , decision, responseId] = interaction.customId.split(":");
  if ((decision !== "accept" && decision !== "deny") || !responseId) {
    return;
  }

  // Claim the interaction immediately (3s window), then edit the original
  // notification with the outcome and drop its buttons.
  await interaction.deferUpdate();

  const result = await api.reviewApplication({
    guildId: interaction.guildId,
    actorDiscordUserId: interaction.user.id,
    responseId,
    decision
  });

  const original = interaction.message.embeds[0];
  const updated = (original ? EmbedBuilder.from(original) : new EmbedBuilder())
    .setColor(result.decision === "accept" ? 0x57f287 : 0xed4245)
    .addFields({
      name: "Decision",
      value: `${result.decision === "accept" ? "Accepted" : "Denied"} by <@${interaction.user.id}>`
    });

  await interaction.editReply({ embeds: [updated], components: [] });
  await interaction.followUp({
    content: `**${result.applicantName}**'s application to **${result.formTitle}** was ${
      result.decision === "accept" ? "accepted" : "denied"
    }.`,
    flags: MessageFlags.Ephemeral
  });
}

// === reply plumbing =========================================================

type RepliableInteraction = ChatInputCommandInteraction | ButtonInteraction | ModalSubmitInteraction;

/** Ephemeral error surface that works before or after a deferral. */
async function replyOrFollowUp(interaction: unknown, content: string): Promise<void> {
  const repliable = interaction as RepliableInteraction;
  if (typeof repliable.isRepliable !== "function" || !repliable.isRepliable()) {
    return;
  }
  try {
    if (repliable.isButton?.() && repliable.deferred) {
      // deferUpdate'd button: editReply would clobber the original message.
      await repliable.followUp({ content, flags: MessageFlags.Ephemeral });
    } else if (repliable.deferred) {
      // Deferred slash command: resolve the pending "thinking…" reply.
      await repliable.editReply({ content });
    } else if (repliable.replied) {
      await repliable.followUp({ content, flags: MessageFlags.Ephemeral });
    } else {
      await repliable.reply({ content, flags: MessageFlags.Ephemeral });
    }
  } catch {
    // Interaction expired — nothing left to tell the user.
  }
}
