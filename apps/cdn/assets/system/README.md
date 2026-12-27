# CDN system assets

Platform-shipped default images, referenced by communities but never editable or
deletable by them. `manifest.json` is the source of truth (checked in); the CDN
syncs each asset into the bucket on boot under a stable, cache-safe key
`system/<id>/<version>.<ext>` and can also serve them straight from this folder as
a fallback. The platform API seeds its default-asset registry from
`GET /v1/system/assets`.

## Contents

- **Rank insignia** (`rank-*.png`) — gold chevrons, bars, and a command star.
- **Department icons** (`dept-*.png`) — police, fire, EMS (Star of Life), dispatch,
  civilian, as white glyphs on a colored tile.
- **ER:LC live map** (`erlc-map-fall.webp`) — the official ER:LC "Fall (blank)"
  map, used as the default base image for the CAD live map on ER:LC communities.
  Its `metadata.mapCalibration` maps game `x`/`z` onto the (square) image. PRC's
  `LocationX`/`LocationZ` are pixel coordinates on this very image, measured from
  its top-left corner, so the calibration is just `0..3121` on both axes. A
  community can override the image and calibration in CAD settings.

## Provenance & licensing

- Rank insignia and department glyphs are generated from the sibling `*.svg`
  sources — standard geometric symbols (chevrons/bars/stars/Star of Life/etc.),
  not third-party artwork.
- `erlc-map-fall.webp` is the official ER:LC map published by Police Roleplay
  Community at `https://api.erlc.gg/maps/fall_blank.png` (converted to WebP). It is
  used to render the live map for ER:LC private-server communities.

## Regenerating

The raster assets and `manifest.json` are produced by `generate.mjs` (rasterizes
the SVG sources and converts a locally-downloaded ER:LC map to WebP, then rewrites
the manifest with dimensions + content hashes). To change an asset, edit its `.svg`
(or bump the map), then:

```bash
# fetch the map once (api.erlc.gg requires a browser User-Agent)
curl -L -H 'User-Agent: Mozilla/5.0' -o /tmp/erlc-assets/fall_blank.png https://api.erlc.gg/maps/fall_blank.png
node apps/cdn/assets/system/generate.mjs
```

Bump an asset's `version` in the manifest when you change its bytes so it lands
under a fresh cache-safe URL (the boot sync also re-uploads when the content hash
changes).
