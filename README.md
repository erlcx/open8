<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/Open8.svg">
    <img src="assets/Open8-dark-text.svg" alt="Open8" width="320">
  </picture>
</h1>

Open8 is free software for running an Emergency Response: Liberty County (ER:LC) roleplay community.
You get a website for managing your members, a dispatch system for patrols and a voice radio. You host
it yourself, and each install runs one community.

> [!WARNING]
> Open8 is in beta. Updates can break things, so back up first.

## What's in it

- **CMS, the community website.** People apply to join, and staff put them in departments and choose what
  each rank can do. It also tracks duty hours, leave and warnings, and holds your announcements and
  documents. Ranks can sync to Discord roles.
- **CAD, for dispatch and patrol.** Dispatchers take 911 calls and send units to them. Officers look up
  people and plates and write records. Fire and EMS crews write fire reports and patient notes. Connect
  your ER:LC private server to see players on the map.
- **Radio, for talking on duty.** Push-to-talk voice channels, and you decide who can use each one. It
  works in the browser or the [Windows app](https://github.com/erlcx/open8/releases). The panic button
  alerts everyone on the CAD and the radio.

You can change the name, logo, colour, ranks, unit statuses and call priorities in the CMS. There's no
paid version.

## Hosting

You need a Linux server with Docker and a domain, or a Railway account. The
[hosting guide](hosting/README.md) has the steps for both.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to run Open8 on your computer and send a change. If you
find a security problem, [report it privately](SECURITY.md) instead of opening an issue.

## License

[AGPL-3.0-or-later](LICENSE). You can host, change and share Open8. If people use your changed
version over the internet, you have to offer them its source code. The sign-in page links to this
repository for that, so point `SOURCE_URL` in `packages/app-shell/src/login-page.tsx` at yours.

The license doesn't cover the ER:LC map in `apps/cdn/assets/system`, which belongs to Police Roleplay
Community. Open8 isn't affiliated with Police Roleplay Community or Roblox.
