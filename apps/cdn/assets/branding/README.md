# CDN branding assets

Generated WebP branding assets served under immutable, versioned
`branding/<id>/<version>.webp` keys. The canonical source artwork remains in the
repo-root `assets/` folder.

Regenerate the CDN payload, manifest, and shared TypeScript URL contract with:

```bash
pnpm --filter @openten8/cdn assets:branding
```

The CDN can derive and cache additional WebP sizes on demand through `?size=`.
When artwork changes, bump `VERSION` in `generate.mjs` before regenerating so
clients receive a new immutable URL.
