<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/Open8.svg">
    <img src="assets/Open8-dark-text.svg" alt="Open8" width="320">
  </picture>
</h1>

A CMS, CAD and radio for one ER:LC roleplay community, hosted by the community itself.

> [!WARNING]
> Open8 is in beta. Things will change between versions, so back up before you update.

- **CMS.** Members, departments, ranks and what each rank may do, applications, announcements,
  documents, licenses and an audit log. Ranks can sync to Discord roles.
- **CAD.** Dispatch, units, calls, a live map, civilians, vehicles, and police and fire/EMS records.
  It can connect to your ER:LC private server.
- **Radio.** Voice channels with push-to-talk and priority traffic, in the browser or the
  [Windows app](https://github.com/erlcx/open8/releases).

Your name, logo, colour, ranks, unit statuses, call priorities and record types are all set in the CMS.
There are no paid features.

## Hosting

Follow [hosting/README.md](hosting/README.md). You need a server with Docker and a domain, or a
Railway account.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) covers running it on your computer and sending changes. Report
security problems [privately](SECURITY.md).

## License

[AGPL-3.0-or-later](LICENSE). You can host, change and share Open8. If people use your changed
version over the internet, you have to offer them its source code. The sign-in page links to this
repository for that, so point `SOURCE_URL` in `packages/app-shell/src/login-page.tsx` at yours.

The license doesn't cover the ER:LC map in `apps/cdn/assets/system`, which belongs to Police Roleplay
Community. Open8 isn't affiliated with Police Roleplay Community or Roblox.
