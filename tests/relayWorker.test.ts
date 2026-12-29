// The relay's request handling, with fake storage and a fake GitHub (nothing is sent).
import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../relay/src/worker";

const PRISM = "https://xpui.app.spotify.com";
const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();

const github = vi.fn(async (url: string) =>
  url.endsWith("/access_tokens")
    ? Response.json({ token: "t", expires_at: "2999-01-01T00:00:00Z" })
    : Response.json({ number: 7, html_url: "https://github.com/a/b/issues/7" }, { status: 201 }),
);
beforeEach(() => {
  github.mockClear();
  vi.stubGlobal("fetch", github);
});
afterEach(() => vi.unstubAllGlobals());

function setup(burstAllows = true) {
  const data = new Map<string, string>();
  const limit = vi.fn(async (_: { key: string }) => ({ success: burstAllows }));
  const env = {
    GITHUB_APP_ID: "1",
    GITHUB_INSTALLATION_ID: "1",
    GITHUB_REPO: "a/b",
    ALLOWED_ORIGINS: PRISM,
    GITHUB_PRIVATE_KEY: pem,
    STATS_TOKEN: "secret",
    LIMITS: {
      get: async (key: string) => data.get(key) ?? null,
      put: async (key: string, value: string) => void data.set(key, value),
    },
    USAGE_BURST: { limit },
  };
  const send = async (path: string, init: { method?: string; origin?: string; body?: unknown } = {}) => {
    const waiting: Promise<unknown>[] = [];
    const headers: Record<string, string> = { "CF-Connecting-IP": "2001:db8:1:2::1", "Content-Type": "text/plain" };
    if (init.origin) headers.Origin = init.origin;
    const body = init.body === undefined ? undefined : JSON.stringify(init.body);
    const res = await worker.fetch(new Request(`https://relay.test${path}`, { method: init.method ?? "GET", headers, body }), env, {
      waitUntil: (p) => void waiting.push(p),
    });
    await Promise.all(waiting);
    return res;
  };
  return { data, limit, send };
}

const report = { kind: "bug", title: "Scan stuck", fields: [{ label: "What happened?", text: "It stopped" }] };
const features = { counts: { grow: 1 }, settings: [], theme: "none", version: "0.4.1" };

describe("relay: who may send", () => {
  it("takes a report from Prism", async () => {
    const res = await setup().send("/report", { method: "POST", origin: PRISM, body: report });
    expect(res.status).toBe(201);
    expect(github).toHaveBeenCalled();
  });

  it("takes a report without an Origin (not a web page)", async () => {
    expect((await setup().send("/report", { method: "POST", body: report })).status).toBe(201);
  });

  it("refuses other websites before anything is stored or posted", async () => {
    const { data, send } = setup();
    for (const origin of ["https://evil.example", "null"]) {
      expect((await send("/report", { method: "POST", origin, body: report })).status).toBe(403);
      expect((await send("/features", { method: "POST", origin, body: features })).status).toBe(403);
    }
    expect(github).not.toHaveBeenCalled();
    expect(data.size).toBe(0);
  });
});

describe("relay: usage burst guard", () => {
  it("counts normally and keys the guard by network", async () => {
    const { data, limit, send } = setup();
    expect((await send("/hello")).status).toBe(204);
    expect((await send("/features", { method: "POST", origin: PRISM, body: features })).status).toBe(200);
    expect([...data.keys()].some((k) => k.startsWith("users:"))).toBe(true);
    expect(limit).toHaveBeenCalledWith({ key: "2001:db8:1:2::/64" });
  });

  it("stores nothing when a sender calls too often", async () => {
    const { data, send } = setup(false);
    expect((await send("/hello")).status).toBe(204);
    expect((await send("/lastfm-key")).status).toBe(410);
    expect((await send("/features", { method: "POST", origin: PRISM, body: features })).status).toBe(429);
    expect(data.size).toBe(0);
  });
});
