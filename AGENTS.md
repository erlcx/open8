# Working with this repo

Guidance for AI agents (Claude Code, etc.) working in Open8.

## How to work here (read this first)

1. **Research before acting.** Read the relevant code before changing it — find the
   schema, the API route, the data hook, and the component involved. Trace how a thing
   actually works rather than assuming. Prefer the dedicated read/search tools.
2. **Propose before large or structural changes.** For anything beyond a small,
   obvious fix — schema changes, new packages/services, routing changes, permission
   model changes, cross-cutting refactors, or anything touching many files — explain
   the plan and the trade-offs and **wait for the user to approve** before implementing.
   Small, local, low-risk edits can be made directly; when in doubt, ask.
3. **Make decisions the user's, not yours.** When a request has a real fork (data model,
   UX direction, scope), surface it and let the user choose instead of guessing.
4. **Always verify.** After changes, run `pnpm typecheck` (and the relevant build/tests)
   and report results honestly. If something fails or was skipped, say so.
5. **Be honest about what's real.** No placeholders, mock data, or fake/no-op features to
   make something look done. If blocked (missing credentials, external setup, a decision),
   document the blocker and stop.

## What this is

Open8 is a self-hosted suite for one ER:LC (Emergency Response: Liberty County) roleplay
community: a **CMS** for managing members, departments, ranks, and permissions, plus a
**CAD** for dispatch and patrol, and a **Radio**. pnpm + Turbo monorepo.

### Apps
- `apps/api` — Fastify platform API (port 4000)
- `apps/auth` — Roblox OAuth + session service (port 4001); exposes `GET /session`, and
  hosts the per-user Discord account-link flow (`/link/discord`). It persists users,
  accounts, sessions, links, and audits through the API's secret-gated internal contract.
- `apps/cdn` — image upload + serving service backed by S3 (port 4002)
- `apps/bot` — Discord bot service (port 4003): one shared platform bot (discord.js gateway +
  slash commands) that syncs CMS ranks/departments to Discord roles. Exposes secret-gated
  `/internal/sync/*`, `/internal/message` (the API posts fully composed notifications through
  it) + guild lookup routes the API/auth call; the API never imports discord.js. Slash commands,
  buttons, and member-join/update events act through the API's secret-gated `/internal/discord/*`
  routes (same shared secret, other direction). Reconciliation consumes API-produced plans
  and reports results to the API; the bot has no direct DB access. Needs the **Server Members**
  privileged intent enabled.
- `apps/integrations` — ER:LC provider adapter and live-state service (port 4004). It owns
  provider encryption/decryption and outbound provider calls; connection targets and health
  persistence go through the API, with no direct DB access.
- `apps/cms` — CMS, React + React Router + React Query + Tailwind (port 5174)
- `apps/cad` — CAD, same stack (port 5175): fixed pages for the board, patrol, lookup, records, the
  map and history
- `apps/radio` — Open8 Radio voice client, same stack as CMS/CAD (port 5177); voice via
  LiveKit (`docker compose up -d` runs the dev media server)
- `apps/desktop` — Electron shell around the CMS, CAD and Radio: push-to-talk keys and mouse buttons
  that work in the game, and a small radio window on top of it

### Packages
- `packages/db` — PostgreSQL + Drizzle schema and client (`@open8/db`)
- `packages/types` — shared domain types (`@open8/types`)
- `packages/permissions` — permission catalog + checks (`@open8/permissions`)
- `packages/service-config` — site address, secrets, and service addresses every service reads
  (`@open8/service-config`)
- `packages/ui` — shared presentational UI components (`@open8/ui`)
- `packages/api` — shared API transport: fetch client + `ApiError` (`@open8/api-client`)
- `packages/app-shell` — shared React app glue for the product apps: login page, auth
  session hooks, `RequireAuth`, query-client factory (`@open8/app-shell`)

## Commands

```bash
pnpm install
pnpm dev            # all apps via turbo (tsx watch hot-reloads the services)
pnpm typecheck      # turbo run typecheck — the primary check
pnpm build
pnpm db:push        # create the DB if needed + push the Drizzle schema
docker compose up -d   # local S3 for the CDN, LiveKit for Radio
pnpm --filter @open8/permissions test   # the permissions unit tests
pnpm --filter @open8/api test           # who can reach every API route (needs Postgres)
pnpm --filter @open8/radio test         # Radio floor-control/priority arbitration
pnpm --filter @open8/integrations test  # reading ER:LC's webhooks
```

Verify a change with `pnpm typecheck` at minimum; build the affected app and run
`@open8/permissions` tests when touching permissions, `@open8/api` tests when adding or
changing a route, or `@open8/radio` tests when
touching Radio's floor control (`apps/radio/src/lib/voice/floor.ts`).

## Conventions & key decisions

- **The API is the sole PostgreSQL owner.** Only `apps/api` and explicit database tooling may
  import `@open8/db` or receive `DATABASE_URL`. Auth, bot, integrations, CDN, and frontend
  services use secret-gated API contracts for platform persistence.

- **Schema changes.** Change the schema directly, run `pnpm db:push` for your own database, then
  `pnpm db:generate` and commit the migration it writes to `apps/api/migrations`. Hosted servers
  apply those when they start. A test fails if the schema and the migrations differ. Nothing has
  been released yet, so **no backwards-compat/fallback shims**.
- **Transactions.** Helpers take `tx: DbExecutor` first and use only that. Outside production,
  using the global `db` inside a transaction throws. Take locks in this order: membership
  (`lockMembership`), dispatch board (`lockBoard`), then the rows being changed.
- **When access changes, say so.** After committing anything that affects what someone may do
  (status, ranks, departments, permissions), call `accessChanged`. It refreshes open apps and
  takes people who lost access off the CAD feed and the radio.
- **Shared code lives in packages — extract on the second consumer, not before.** The product
  apps (CMS/CAD/Radio) stay thin around the shared packages, each at its own altitude:
  presentational components in `@open8/ui`, transport in `@open8/api-client`, React app glue
  (login, auth session, query client) in `@open8/app-shell`. When you're about to copy a
  component or helper from one app into another, move it to the right package instead — copies
  drift. But don't pre-abstract: code used by a single app stays in that app until a real second
  consumer exists, and app-specific things (each app's endpoint client, nav/top bars) are not
  duplication — a wrong abstraction costs more than a copy that hasn't been needed twice yet.
  Gotcha: every package that renders Tailwind classes must be listed in **each app's**
  `tailwind.config.ts` content globs (like `ui` and `app-shell` are), or its classes get
  purged and components silently render unstyled.
- **One community per install.** The `community` table holds a single row, so nothing carries a
  `community_id` and no URL names the community. Routes are `/v1/members`, `/v1/cad/units`, and so
  on. Handlers call `getCommunityAccess(context)`, which answers 404 for non-members and 403 for
  suspended or banned ones. The Roblox account in `OWNER_ROBLOX_ID` sets the site up through the
  CMS on first sign-in.
- **The CMS menu has seven entries.** Everything an owner configures lives under Settings
  (`features/settings/sections.ts`); a new page goes there or inside an existing one, not in the
  menu. Members see the entries their ranks let them use.
- **Getting in.** People apply, join a public community, use a join link, or are added by Roblox
  username (`routes/join.ts`). A link or invitation acts with its creator's authority at the moment
  it's used. Every new member goes through `addMember` and every department placement through
  `joinDepartment` (which gives the next free callsign), both in `lib/membership.ts`.
- **Human-readable URLs, not UUIDs.** Departments and members route by their own unique `slug`. A
  department's slug is derived from its (required) short name. The API resolves a ref as a UUID or
  a slug. Inside handlers, use the resolved entity id for foreign keys; detail pages are cached by
  the URL slug, so **mutations invalidate the community scope** `["community"]` to refresh reliably.
- **Rank-based authority — and there is no separate "roles" or "staff" concept.** Ranks are the
  whole hierarchy. A department is a rank ladder; the community has its own ladder of **community
  ranks** (department-less ranks) seeded with two non-deletable system ranks: **Owner** (admin) and
  **Everyone** (the implicit baseline every member carries). Each **rank carries permissions**, and
  permissions are **tiered**: *department-tier* perms apply to a department rank's department (or
  community-wide on a community rank); *community-tier* perms (records, schemas, the community
  application, audit, roles, etc.) are only grantable by community ranks. An **Administrator** rank flag grants every permission its scope allows. The community
  **owner is implicitly above everything** in the resolver. **Escalation guards** stop a non-owner
  from putting on (or handing out) a rank with permissions they don't hold. Catalog + tier helpers
  (`permissionTier`, `canRankGrant`, `rankPermissionKeys`) + `canManageDepartment` live in
  `@open8/permissions`; the per-route resolver is `apps/api/src/lib/access.ts`.
- **One board.** Units and calls aren't tied to a department. Every change to them goes through
  `changeBoard` in `routes/cad-dispatch.ts`, and is sent out with `publishDispatchSnapshot`.
- **Panic is shared by the CAD and the Radio** (`routes/panic.ts`). It gives radio priority, and
  clears itself after 30 minutes.
- **From the game.** Members type `;ts` and `;panic` in ER:LC's chat; `apps/integrations` reads them
  from the signed webhook and `lib/game-commands.ts` acts with the member's own permissions. PRC
  doesn't publish the webhook's format, so reading it is defensive.
- **Duty hours** are counted from CAD sessions plus staff corrections (`lib/duty-hours.ts`), by day
  in the community's time zone (`lib/days.ts`). Ranks ask for weekly hours, and leave takes days off.
- **Warnings** count until they run out or are withdrawn. Members see their own, never who gave them.
- **Radio channels:** a member talks on one and can listen to more. Listening uses its own token
  that can't publish, and doesn't count towards a channel's limit.
- **One address.** Everything is served under `OPEN8_URL`: `/cms`, `/cad`, `/radio`, `/api`,
  `/auth`, `/images`, `/live`. The web apps only use those paths (`site` in `@open8/app-shell`),
  and Vite forwards them to the services in development. Image links are stored as `/images/…`,
  without the domain. Every service secret is worked out from `OPEN8_SECRET`.
- **Images** go through the CDN service (`api.uploadImage`); use the `ImageUpload` and
  identity components in `@open8/ui`. Without a picture, people show their initials
  (`PersonAvatar`), departments their short name on their colour (`DepartmentPlate`,
  `DepartmentCrest`), the community its initial (`CommunityCrest`), and ranks nothing
  (`RankInsignia`). Never show a missing-image icon.
- **The look.** Tokens and what they mean are at the top of `packages/ui/src/styles.css`.
  `primary` is the community's colour, for the main action only. Status colours never change
  meaning. Surfaces differ by lightness; lines only separate rows. Show a status when it's
  unusual, not on every row.
- **Permission checks are enforced on the backend**, not just hidden in the UI. Audit important
  staff/member/CAD actions.
- **UI copy:** placeholders are example values (ER:LC-themed), not instructions; optionality is
  shown by the absence of a required `*`, never by the word "Optional".
