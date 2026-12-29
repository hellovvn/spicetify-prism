// Prism's report relay (Cloudflare Worker).
// Prism sends POST /report with a ReportInput (JSON). The relay checks it, applies the
// rate limits, and opens a GitHub issue as the "prism-reports" GitHub App.
// GET /hello is Prism's once-per-start hello: it counts distinct callers per day,
// anonymously (src/usage.ts); GET /usage reads the counts with the STATS_TOKEN secret.
// GET /lastfm-key handed out Prism's shared Last.fm key until 2026-12-01 (Last.fm's API
// went paid and Prism stopped using it). Old installs still call it once per start, so
// it still COUNTS them, but answers 410 Gone with no key.
// POST /features takes Prism's anonymous daily feature counts (src/features.ts); /usage
// returns those too.
// The App's private key lives ONLY here (Cloudflare secret GITHUB_PRIVATE_KEY), never in Prism.
// Setup and how to switch repos: relay/README.md.

import { buildIssue, parseReport } from "./report";
import { importPrivateKey, makeAppJwt } from "./githubAuth";
import { countUser, isUsageAuthorized, readUsage } from "./usage";
import { parseFeatureReport, readFeatures, recordFeatures } from "./features";
import { declaredTooLong, hashPepper, isAllowedSender, senderId } from "./limits";

// Minimal type for the KV binding, so the project needs no Cloudflare type package.
interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

/** Cloudflare's Rate Limiting binding (wrangler.toml [[ratelimits]]). */
interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

interface Env {
  GITHUB_APP_ID: string;
  GITHUB_INSTALLATION_ID: string;
  /** "owner/repo" the issues go to. Change this to switch to a private repo. */
  GITHUB_REPO: string;
  /** Comma-separated origins allowed to call the relay from a browser (CORS). */
  ALLOWED_ORIGINS: string;
  /** "off" turns reporting off without a redeploy of Prism. */
  REPORTS_ENABLED?: string;
  GITHUB_PRIVATE_KEY: string;
  /** Secret for GET /usage (Authorization: Bearer <token>). Unset = /usage answers 404. */
  STATS_TOKEN?: string;
  /** Secret mixed into IP hashes. Unset = STATS_TOKEN is used instead (see limits.ts). */
  USAGE_PEPPER?: string;
  LIMITS: KV;
  /** Burst guard for /report: 1 per sender per minute. Missing = only the KV counters. */
  REPORT_BURST?: RateLimiter;
  /** Burst guard for the usage counts: 10 per sender per minute. Missing = no guard. */
  USAGE_BURST?: RateLimiter;
}

/** The part of Cloudflare's ExecutionContext the relay uses. */
interface Ctx {
  waitUntil(promise: Promise<unknown>): void;
}

const MAX_BODY_BYTES = 20_000;
const MAX_FEATURES_BYTES = 2_000;
const PER_SENDER_PER_HOUR = 3;
const ALL_SENDERS_PER_DAY = 50;
const USER_AGENT = "prism-reports-relay";

export default {
  async fetch(request: Request, env: Env, ctx?: Ctx): Promise<Response> {
    const cors = corsHeaders(request, env);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);
    if (url.pathname === "/hello" || url.pathname === "/lastfm-key") {
      if (request.method !== "GET") return reply(405, { ok: false, error: "Use GET." }, cors);
      // Anonymous daily count (src/usage.ts), finished after the reply so it never slows Prism.
      // The pepper must stay secret (USAGE_PEPPER, else STATS_TOKEN); without it nothing is counted.
      const pepper = hashPepper(env);
      if (pepper && ctx) {
        const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
        ctx.waitUntil(
          countHello(env, ip, pepper).catch((e) =>
            console.log("usage count failed:", e instanceof Error ? e.message : String(e)),
          ),
        );
      }
      if (url.pathname === "/lastfm-key") {
        return reply(410, { ok: false, error: "Prism no longer uses Last.fm. Update Prism." }, cors);
      }
      return new Response(null, { status: 204, headers: { ...cors, "Cache-Control": "no-store" } });
    }
    if (url.pathname === "/usage") {
      if (!isUsageAuthorized(request.headers.get("Authorization"), env.STATS_TOKEN)) {
        return reply(404, { ok: false, error: "Not found." }, cors);
      }
      const days = Math.min(Math.max(Number(url.searchParams.get("days")) || 30, 1), 90);
      const now = new Date();
      return reply(
        200,
        { ok: true, days: await readUsage(env.LIMITS, now, days), features: await readFeatures(env.LIMITS, now, days) },
        cors,
      );
    }
    if (url.pathname === "/features") {
      if (request.method !== "POST") return reply(405, { ok: false, error: "Use POST." }, cors);
      if (!isAllowedSender(request.headers.get("Origin"), env.ALLOWED_ORIGINS)) {
        return reply(403, { ok: false, error: "Not allowed from this website." }, cors);
      }
      const pepper = hashPepper(env);
      if (!pepper) return new Response(null, { status: 204, headers: cors }); // counting not set up: accept and drop
      if (declaredTooLong(request.headers.get("Content-Length"), MAX_FEATURES_BYTES)) {
        return reply(413, { ok: false, error: "Too long." }, cors);
      }
      const text = await request.text();
      if (text.length > MAX_FEATURES_BYTES) return reply(413, { ok: false, error: "Too long." }, cors);
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        return reply(400, { ok: false, error: "Not valid JSON." }, cors);
      }
      const parsed = parseFeatureReport(raw);
      if (!parsed.ok) return reply(400, { ok: false, error: parsed.error }, cors);
      const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
      try {
        if (await usageBurst(env, ip)) return reply(429, { ok: false, error: "Please try again later." }, cors);
        await recordFeatures(env.LIMITS, parsed.report, ip, new Date(), pepper);
      } catch (e) {
        console.log("feature count failed:", e instanceof Error ? e.message : String(e));
        return reply(503, { ok: false, error: "Couldn't save." }, cors);
      }
      return reply(200, { ok: true }, cors);
    }
    if (url.pathname !== "/report") return reply(404, { ok: false, error: "Not found." }, cors);
    if (request.method !== "POST") return reply(405, { ok: false, error: "Use POST." }, cors);
    if (!isAllowedSender(request.headers.get("Origin"), env.ALLOWED_ORIGINS)) {
      return reply(403, { ok: false, error: "Not allowed from this website." }, cors);
    }
    if (env.REPORTS_ENABLED === "off") {
      return reply(503, { ok: false, error: "Reporting is turned off right now." }, cors);
    }

    if (declaredTooLong(request.headers.get("Content-Length"), MAX_BODY_BYTES)) {
      return reply(413, { ok: false, error: "The report is too long." }, cors);
    }
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return reply(413, { ok: false, error: "The report is too long." }, cors);

    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return reply(400, { ok: false, error: "The report isn't valid JSON." }, cors);
    }
    const parsed = parseReport(raw);
    if (!parsed.ok) return reply(400, { ok: false, error: parsed.error }, cors);

    let limited: string | null;
    try {
      limited = await checkRateLimits(request, env);
    } catch (e) {
      // KV failed (e.g. the daily write quota ran out). Fail CLOSED: without the counters
      // nothing stops a flood of public issues, so say "later" instead of posting.
      console.log("rate limit check failed:", e instanceof Error ? e.message : String(e));
      return reply(503, { ok: false, error: "Prism's report service is busy. Please try again later." }, cors);
    }
    if (limited) return reply(429, { ok: false, error: limited }, cors);

    try {
      const issue = await createIssue(env, buildIssue(parsed.report));
      return reply(201, { ok: true, number: issue.number, url: issue.url }, cors);
    } catch (e) {
      console.log("GitHub error:", e instanceof Error ? e.message : String(e));
      return reply(502, { ok: false, error: "Couldn't send the report. Please try again later." }, cors);
    }
  },
};

// ---- Usage counts ----

/** True when this sender called the counting endpoints too often in the last minute. */
async function usageBurst(env: Env, ip: string): Promise<boolean> {
  if (!env.USAGE_BURST) return false;
  return !(await env.USAGE_BURST.limit({ key: senderId(ip) })).success;
}

async function countHello(env: Env, ip: string, pepper: string): Promise<void> {
  if (await usageBurst(env, ip)) return;
  await countUser(env.LIMITS, ip, new Date(), pepper);
}

// ---- Rate limits ----
// 1. REPORT_BURST (Cloudflare's Rate Limiting binding): 1 per sender per minute. It counts
//    atomically, so parallel requests can't all slip through like they can with KV.
// 2. KV counters for the long windows (3 per sender per hour, 50 per day in total). KV is
//    read-then-write and eventually consistent, so these are approximate.
// The burst guard runs first, so a request it rejects never uses up the day's counter.

async function checkRateLimits(request: Request, env: Env): Promise<string | null> {
  const now = new Date();
  const hour = now.toISOString().slice(0, 13); // "2026-11-25T14"
  const day = now.toISOString().slice(0, 10);

  // A sender = their IPv4 address or IPv6 /64 network (limits.ts).
  const ip = senderId(request.headers.get("CF-Connecting-IP") ?? "unknown");

  if (env.REPORT_BURST) {
    const { success } = await env.REPORT_BURST.limit({ key: ip });
    if (!success) return "Please wait a minute before sending another report.";
  }

  // The sender's IP is only kept as a hash salted with a secret and the hour, for an hour.
  // No secret set = still salted with the hour, so the hash never matches a plain IP hash.
  const sender = await sha256Hex(`${hashPepper(env)}|report|${hour}|${ip}`);

  const senderKey = `sender:${sender}:${hour}`;
  const dayKey = `day:${day}`;
  const senderCount = Number((await env.LIMITS.get(senderKey)) ?? "0");
  const dayCount = Number((await env.LIMITS.get(dayKey)) ?? "0");

  if (senderCount >= PER_SENDER_PER_HOUR) return "You've sent a few reports already. Please try again in an hour.";
  if (dayCount >= ALL_SENDERS_PER_DAY) return "Prism has had a lot of reports today. Please try again tomorrow.";

  await env.LIMITS.put(senderKey, String(senderCount + 1), { expirationTtl: 3600 });
  await env.LIMITS.put(dayKey, String(dayCount + 1), { expirationTtl: 2 * 86400 });
  return null;
}

async function sha256Hex(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

// ---- GitHub ----

let cachedToken: { token: string; expiresAt: number } | null = null;

async function installationToken(env: Env): Promise<string> {
  if (cachedToken && cachedToken.expiresAt - Date.now() > 5 * 60_000) return cachedToken.token;

  const key = await importPrivateKey(env.GITHUB_PRIVATE_KEY);
  const jwt = await makeAppJwt(env.GITHUB_APP_ID, key, Math.floor(Date.now() / 1000));
  const res = await fetch(
    `https://api.github.com/app/installations/${env.GITHUB_INSTALLATION_ID}/access_tokens`,
    { method: "POST", headers: githubHeaders(jwt) },
  );
  if (!res.ok) throw new Error(`access token: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as { token: string; expires_at: string };
  cachedToken = { token: data.token, expiresAt: Date.parse(data.expires_at) };
  return data.token;
}

async function createIssue(
  env: Env,
  issue: { title: string; body: string; labels: string[] },
): Promise<{ number: number; url: string }> {
  const token = await installationToken(env);
  const post = (payload: object) =>
    fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/issues`, {
      method: "POST",
      headers: { ...githubHeaders(token), "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

  let res = await post(issue);
  // If GitHub refuses the labels (422 Validation failed), still post the report (the title
  // says Bug/Idea anyway). Not on other errors: a 403 is usually a rate limit, and posting
  // again would only add to it.
  if (res.status === 422) {
    console.log("Issue with labels refused:", res.status, await res.text());
    res = await post({ title: issue.title, body: issue.body });
  }
  if (!res.ok) throw new Error(`create issue: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as { number: number; html_url: string };
  return { number: data.number, url: data.html_url };
}

function githubHeaders(bearer: string): Record<string, string> {
  return {
    Authorization: `Bearer ${bearer}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": USER_AGENT,
  };
}

// ---- HTTP helpers ----

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get("Origin") ?? "";
  const allowed = env.ALLOWED_ORIGINS.split(",").map((s) => s.trim());
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  if (allowed.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function reply(status: number, body: object, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}
