# Hosting OpenTen8

Everything runs on one address, for example `https://cad.example.com`. There are two ways to host it:

- [Your own server](#your-own-server), with Docker. This includes Radio voice.
- [Railway](#railway). Radio voice needs LiveKit Cloud there, because Railway doesn't carry UDP.

## Before you start

Pick the address first, because the apps below need it.

**Roblox (required).** Create an OAuth 2.0 app at
[create.roblox.com/dashboard/credentials](https://create.roblox.com/dashboard/credentials) with the
`openid` and `profile` scopes and this redirect URL:

```text
https://cad.example.com/auth/callback
```

**Discord.** To link accounts and sync ranks to roles, create an application at
[discord.com/developers/applications](https://discord.com/developers/applications). Turn on **Server
Members Intent** on its Bot page and add these redirect URLs:

```text
https://cad.example.com/auth/link/discord/callback
https://cad.example.com/api/v1/discord/installed
```

## Your own server

You need an x86-64 Linux server with [Docker](https://docs.docker.com/engine/install/) and a domain pointing
at it. OpenTen8 uses about 700 MB of memory when idle, so get at least 2 GB.

Open these ports in the firewall:

| Port | For |
| --- | --- |
| 80 and 443, TCP | The site. OpenTen8 gets its own HTTPS certificate. |
| 7882 UDP and 7881 TCP | Radio voice. The rest works without them. |

1. Copy [`docker-compose.yml`](docker-compose.yml) and [`.env.example`](.env.example) into an empty
   folder on the server, and rename the second one to `.env`.
2. Fill in `.env`. The comments say where each value comes from.
3. Start it:

   ```bash
   docker compose up -d
   ```

4. Open your address and sign in with the Roblox account from `OWNER_ROBLOX_ID`. You set up the
   community there, and end on a status page that names anything still missing.

After changing `.env`, run `docker compose up -d` again.

### Updating

Make a backup first. The database updates itself when the new version starts, and an older version
may not work with it afterwards.

```bash
docker compose pull
docker compose up -d
```

### Backing up

```bash
docker compose exec -T database pg_dump -U openten8 -Fc openten8 > database.dump
docker compose cp storage:/data ./images
```

Keep `database.dump`, `images` and `.env` somewhere other than the server. Delete the old `images`
folder before the next backup, or the copy goes inside it.

### Restoring

In a folder with the backup, its `.env` and `docker-compose.yml`, on a server where OpenTen8 hasn't
run yet:

```bash
docker compose up -d --wait database storage
docker compose exec -T database pg_restore -U openten8 -d openten8 < database.dump
docker compose cp ./images/. storage:/data
docker compose up -d
```

### Your own S3 bucket

Images go to the S3 server in the compose file. To use a bucket from Cloudflare R2, Backblaze B2, AWS
or anyone else, add these to `.env`. The bucket can stay private.

```env
S3_ENDPOINT=https://...
S3_REGION=auto
S3_ACCESS_KEY=...
S3_SECRET_KEY=...
S3_BUCKET=...
```

If your provider puts the bucket name in the domain, add `S3_FORCE_PATH_STYLE=false`. Images already
uploaded don't move with the setting.

### Your own reverse proxy

If nginx, Traefik or a tunnel already handles HTTPS, add `PORT=8080` to `.env`. OpenTen8 then serves
plain HTTP on that port. Replace its two `ports` in `docker-compose.yml` with:

```yaml
      - "127.0.0.1:8080:8080"
```

The proxy has to pass WebSockets on, leave responses unbuffered, and set `X-Forwarded-For` and
`X-Forwarded-Proto`. Without `X-Forwarded-For`, all your members share one rate limit.

### If voice doesn't connect

The voice server looks up its public address on its own. If it gets the wrong one, set
`VOICE_IP=<the server's public address>` in `.env`.

## Railway

In one project, add a **PostgreSQL** database, a **bucket**, and a service from the Docker image named
in [`docker-compose.yml`](docker-compose.yml). Give the service these variables, replacing `Postgres`
and `Bucket` if yours have other names:

```env
OPENTEN8_URL=https://cad.example.com
OPENTEN8_SECRET=<a long random value: openssl rand -hex 32>
OWNER_ROBLOX_ID=
ROBLOX_CLIENT_ID=
ROBLOX_CLIENT_SECRET=
PORT=8080
DATABASE_URL=${{Postgres.DATABASE_URL}}
S3_ENDPOINT=${{Bucket.ENDPOINT}}
S3_REGION=${{Bucket.REGION}}
S3_ACCESS_KEY=${{Bucket.ACCESS_KEY_ID}}
S3_SECRET_KEY=${{Bucket.SECRET_ACCESS_KEY}}
S3_BUCKET=${{Bucket.BUCKET}}
S3_FORCE_PATH_STYLE=false
```

Add the three `DISCORD_` ones from [`.env.example`](.env.example) if you use Discord. Under the
service's networking settings, add your domain with 8080 as the port. `OPENTEN8_URL` has to match it.

Run one replica only. Live updates only reach people connected to the same one.

To update, redeploy the service. Back up the database first.

### Radio voice

Create a project on [LiveKit Cloud](https://cloud.livekit.io), add its values, and point its webhook at
`https://cad.example.com/api/v1/radio/webhook`:

```env
LIVEKIT_HOST_URL=https://<project>.livekit.cloud
LIVEKIT_WS_URL=wss://<project>.livekit.cloud
LIVEKIT_API_KEY=
LIVEKIT_API_SECRET=
```

Without them, voice is off. You can turn Radio off in the CMS settings.

## The desktop app

Members on Windows can install the app from
[the releases page](https://github.com/erlcx/openten8/releases). It has the CMS, CAD and Radio in one
window, and push-to-talk that works while the game is focused. On first launch it asks for your
address. It updates itself.

The installer isn't signed yet, so Windows may warn about it.

## Changing the address or the secret

Images and accounts keep working on a new address. Update `OPENTEN8_URL` and the redirect URLs in the
Roblox and Discord apps, and paste the new webhook URL into your ER:LC server if you use it.

`OPENTEN8_SECRET` encrypts the stored ER:LC server key. If you change it, connect the game server
again in the CMS.
