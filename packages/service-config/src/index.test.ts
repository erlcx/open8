import { afterEach, expect, it, vi } from "vitest";

const SECRET = "0123456789abcdef0123456789abcdef";

async function load(env: Record<string, string>) {
  vi.resetModules();
  for (const name of ["NODE_ENV", "OPEN8_SECRET", "OPEN8_URL", "CORS_ORIGIN", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"]) {
    vi.stubEnv(name, env[name]);
  }
  return import("./index");
}

afterEach(() => vi.unstubAllEnvs());

it("won't start in production without a real secret and address", async () => {
  const site = { NODE_ENV: "production", OPEN8_URL: "https://cad.example.com" };
  await expect(load(site)).rejects.toThrow("OPEN8_SECRET");
  await expect(load({ ...site, OPEN8_SECRET: "short" })).rejects.toThrow("at least 32");
  await expect(load({ NODE_ENV: "production", OPEN8_SECRET: SECRET })).rejects.toThrow(
    "OPEN8_URL"
  );
});

it.each(["cad.example.com", "https://example.com/cad", "ftp://example.com", "https://a.com?x=1"])(
  "rejects %s as the site address",
  async (OPEN8_URL) => {
    await expect(load({ OPEN8_URL })).rejects.toThrow("nothing after the domain");
  }
);

it("puts everything under the site address", async () => {
  const config = await load({
    NODE_ENV: "production",
    OPEN8_SECRET: SECRET,
    OPEN8_URL: "https://cad.example.com/"
  });
  expect(config.publicUrl("auth")).toBe("https://cad.example.com/auth");
  expect(config.siteOrigins).toEqual(["https://cad.example.com"]);
});

it("gives each purpose its own key, the same one every time", async () => {
  const first = await load({ OPEN8_SECRET: SECRET });
  const keys = (["internal", "game-server-keys", "livekit"] as const).map((purpose) =>
    first.secretFor(purpose).toString("hex")
  );
  expect(new Set(keys).size).toBe(3);

  const again = await load({ OPEN8_SECRET: SECRET });
  expect(again.secretFor("livekit").toString("hex")).toBe(keys[2]);

  const other = await load({ OPEN8_SECRET: SECRET.toUpperCase() });
  expect(other.secretFor("livekit").toString("hex")).not.toBe(keys[2]);
});

it("recognises only the exact internal secret", async () => {
  const { internalSecret, isInternalSecret } = await load({ OPEN8_SECRET: SECRET });
  expect(isInternalSecret(internalSecret)).toBe(true);
  for (const wrong of [undefined, "", internalSecret.slice(1), [internalSecret], "é".repeat(64)]) {
    expect(isInternalSecret(wrong)).toBe(false);
  }
});

it("won't use the public voice credentials in production", async () => {
  const site = { NODE_ENV: "production", OPEN8_SECRET: SECRET, OPEN8_URL: "https://a.com" };
  const { livekitCredentials, secretFor } = await load(site);
  expect(livekitCredentials()).toEqual({
    key: "open8",
    secret: secretFor("livekit").toString("hex")
  });

  const development = (await load({})).livekitCredentials();
  for (const copied of [
    { LIVEKIT_API_KEY: development.key, LIVEKIT_API_SECRET: "their own" },
    { LIVEKIT_API_KEY: "theirs", LIVEKIT_API_SECRET: development.secret }
  ]) {
    const config = await load({ ...site, ...copied });
    expect(() => config.livekitCredentials()).toThrow("public development ones");
  }
});
