import { afterEach, expect, it, vi } from "vitest";

const SECRET = "0123456789abcdef0123456789abcdef";

async function load(env: Record<string, string>) {
  vi.resetModules();
  for (const name of ["NODE_ENV", "OPENTEN8_SECRET", "OPENTEN8_URL", "CORS_ORIGIN"]) {
    vi.stubEnv(name, env[name]);
  }
  return import("./index");
}

afterEach(() => vi.unstubAllEnvs());

it("won't start in production without a real secret and address", async () => {
  const site = { NODE_ENV: "production", OPENTEN8_URL: "https://cad.example.com" };
  await expect(load(site)).rejects.toThrow("OPENTEN8_SECRET");
  await expect(load({ ...site, OPENTEN8_SECRET: "short" })).rejects.toThrow("at least 32");
  await expect(load({ NODE_ENV: "production", OPENTEN8_SECRET: SECRET })).rejects.toThrow(
    "OPENTEN8_URL"
  );
});

it.each(["cad.example.com", "https://example.com/cad", "ftp://example.com", "https://a.com?x=1"])(
  "rejects %s as the site address",
  async (OPENTEN8_URL) => {
    await expect(load({ OPENTEN8_URL })).rejects.toThrow("nothing after the domain");
  }
);

it("puts everything under the site address", async () => {
  const config = await load({
    NODE_ENV: "production",
    OPENTEN8_SECRET: SECRET,
    OPENTEN8_URL: "https://cad.example.com/"
  });
  expect(config.publicUrl("auth")).toBe("https://cad.example.com/auth");
  expect(config.siteOrigins).toEqual(["https://cad.example.com"]);
});

it("gives each purpose its own key, the same one every time", async () => {
  const first = await load({ OPENTEN8_SECRET: SECRET });
  const keys = (["internal", "game-server-keys", "livekit"] as const).map((purpose) =>
    first.secretFor(purpose).toString("hex")
  );
  expect(new Set(keys).size).toBe(3);

  const again = await load({ OPENTEN8_SECRET: SECRET });
  expect(again.secretFor("livekit").toString("hex")).toBe(keys[2]);

  const other = await load({ OPENTEN8_SECRET: SECRET.toUpperCase() });
  expect(other.secretFor("livekit").toString("hex")).not.toBe(keys[2]);
});
