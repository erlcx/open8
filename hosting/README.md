# Hosting Open8

Everything runs on one address, for example `https://cad.example.com`. There are two ways to host it:

- [Your own server](#your-own-server), with Docker. This includes Radio voice.
- [Railway](#railway). Radio voice needs LiveKit Cloud there, because Railway doesn't carry UDP.

## Before you start

Pick the address first, because the apps below need it. On Railway you get one when you deploy, so
[start there](#railway) instead.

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
at it. Open8 uses about 700 MB of memory when idle, so get at least 2 GB.

Open these ports in the firewall:

| Port | For |
| --- | --- |
| 80 and 443, TCP | The site. Open8 gets its own HTTPS certificate. |
| 7882 UDP and 7881 TCP | Radio voice. The rest works without them. |

1. Copy [`docker-compose.yml`](docker-compose.yml) and [`.env.example`](.env.example) into an empty
   folder on the server, and rename the second one to `.env`.
2. Fill in `.env`. The comments say where each value comes from.
3. Start it:

   ```bash
   docker compose up -d
   ```

4. Open your address and sign in with the Roblox account from `OWNER_ROBLOX_ID`. You set up the
   community there. Settings > Connections then names anything still missing.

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
docker compose exec -T database pg_dump -U open8 -Fc open8 > database.dump
docker compose cp storage:/data ./images
```

Keep `database.dump`, `images` and `.env` somewhere other than the server. Delete the old `images`
folder before the next backup, or the copy goes inside it.

### Restoring

In a folder with the backup, its `.env` and `docker-compose.yml`, on a server where Open8 hasn't
run yet:

```bash
docker compose up -d --wait database storage
docker compose exec -T database pg_restore -U open8 -d open8 < database.dump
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

If nginx, Traefik or a tunnel already handles HTTPS, add `PORT=8080` to `.env`. Open8 then serves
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

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/GZrAkO)

The button sets up Open8, its database and its image storage. It asks for `OWNER_ROBLOX_ID`, your Roblox
user ID, which is the number in your profile's URL.

1. When it's running, open the address Railway gave the Open8 service and press **Continue with Roblox**.
   The page tells you which Roblox app to create and the redirect URL to give it.
2. Add the app's `ROBLOX_CLIENT_ID` and `ROBLOX_CLIENT_SECRET` to the Open8 service's variables and deploy
   the change.
3. Sign in and set up the community. Settings > Connections has the steps for Discord and voice.

To use your own domain, add it under the service's networking settings with 8080 as the port. Set
`OPEN8_URL` to it, for example `https://cad.example.com`, and change the redirect URLs in your Roblox and
Discord apps.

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
[the releases page](https://github.com/erlcx/open8/releases). It has the CMS, CAD and Radio in one
window, and push-to-talk that works while the game is focused. On first launch it asks for your
address. It updates itself.

The installer isn't signed yet, so Windows may warn about it.

## Changing the address or the secret

Images and accounts keep working on a new address. Update `OPEN8_URL` and the redirect URLs in the
Roblox and Discord apps, and paste the new webhook URL into your ER:LC server if you use it.

`OPEN8_SECRET` encrypts the stored ER:LC server key. If you change it, connect the game server
again in the CMS.
