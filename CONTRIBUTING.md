# Contributing

Bug reports and pull requests are welcome. Open an issue before starting on something large, so we
can agree on it first.

## Running it

You need Node.js 24, pnpm 11, PostgreSQL and Docker.

1. Copy `.env.example` to `.env`. Set `DATABASE_URL` to your PostgreSQL, `OWNER_ROBLOX_ID` to your
   Roblox user ID and `AUTH_DEV_LOGIN` to `true`.
2. Start it:

   ```bash
   pnpm install
   docker compose up -d   # image storage and the voice server
   pnpm db:push           # creates the database
   pnpm dev
   ```

3. Open <http://localhost:5174/cms/>, choose **Developer login** and sign in with your Roblox user ID.
   That makes you the owner. Any other ID gives you a second person to test with.

The CAD is at <http://localhost:5175/cad/>, Radio at <http://localhost:5177/radio/>, and `pnpm desktop`
opens the desktop app. Roblox sign-in, Discord and ER:LC need the keys described in `.env.example`.

[AGENTS.md](AGENTS.md) explains how the code is organised and the conventions it follows.

## Sending a change

- Keep each pull request to one thing.
- Run `pnpm typecheck` and the tests of what you touched. The API tests need PostgreSQL on your own
  computer and make their own databases.
- After changing the database schema, run `pnpm db:generate` and commit the migration it writes.
- Your change is licensed under the [AGPL-3.0-or-later](LICENSE), like the rest.
