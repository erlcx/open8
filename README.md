<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/Open8.svg">
    <img src="assets/Open8-dark-text.svg" alt="Open8" width="320">
  </picture>
</h1>

Free, self-hosted CMS, CAD and radio for ER:LC communities.

> [!WARNING]
> Open8 is in beta. Updates can break things, so back up first.

- **CMS:** applications, departments, ranks and permissions, duty hours, leave, warnings, documents,
  Discord role sync
- **CAD:** 911 calls, units, live map, civilians, vehicles, BOLOs, police and fire/EMS records
- **Radio:** push-to-talk, priority, panic button, in the browser or the
  [Windows app](https://github.com/erlcx/open8/releases)

All three share one login, and you can put your own name, logo and colour on them.

## Hosting

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/GZrAkO)

Or use your own Linux server with Docker and a domain. The [hosting guide](hosting/README.md) has the
steps for both.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to run Open8 on your computer and send a change. If you
find a security problem, [report it privately](SECURITY.md) instead of opening an issue.

## License

[AGPL-3.0-or-later](LICENSE). You can host, change and share Open8. If people use your changed
version over the internet, you have to offer them its source code. The sign-in page links to this
repository for that, so point `SOURCE_URL` in `packages/app-shell/src/login-page.tsx` at yours.

The license doesn't cover the ER:LC map in `apps/cdn/assets/system`, which belongs to Police Roleplay
Community. Open8 isn't affiliated with Police Roleplay Community or Roblox.
