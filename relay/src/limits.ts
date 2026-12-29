// Small pure helpers for the relay's rate limits and IP hashing (tests/relayReport.test.ts).

/**
 * Who a sender is, for rate limits: the full IPv4 address, or the first 4 groups of an
 * IPv6 address (its /64 network). One home or phone usually gets a whole /64, so keying on
 * the full IPv6 address would let one person pick a new address for every request.
 */
export function senderId(ip: string): string {
  const s = ip.trim().toLowerCase().replace(/%.*$/, ""); // drop a zone id ("fe80::1%eth0")
  if (!s.includes(":")) return s; // IPv4 (or "unknown")
  const toGroups = (part: string) => (part ? part.split(":") : []);
  let groups: string[];
  if (s.includes("::")) {
    const [head, tail] = s.split("::");
    const left = toGroups(head);
    const right = toGroups(tail ?? "");
    const dotted = right.length > 0 && right[right.length - 1].includes(".") ? 1 : 0; // "::ffff:1.2.3.4" = 2 groups
    const missing = Math.max(0, 8 - left.length - right.length - dotted);
    groups = [...left, ...Array(missing).fill("0"), ...right];
  } else {
    groups = s.split(":");
  }
  const prefix = groups.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16));
  while (prefix.length < 4) prefix.push("0");
  return `${prefix.join(":")}::/64`;
}

/**
 * The secret mixed into IP hashes. USAGE_PEPPER when set; otherwise STATS_TOKEN, which was
 * the pepper before USAGE_PEPPER existed (so older deploys keep counting the same way).
 * Empty = no secret is set.
 */
export function hashPepper(env: { USAGE_PEPPER?: string; STATS_TOKEN?: string }): string {
  return (env.USAGE_PEPPER ?? "").trim() || (env.STATS_TOKEN ?? "").trim();
}

/**
 * May a request with this Origin header send something? Browsers always add Origin to a
 * POST, and CORS alone only hides the ANSWER from other websites: a text/plain POST from
 * any page would still be handled. No Origin = not a browser page (curl, tests): allowed,
 * because such a caller could make up any Origin anyway.
 */
export function isAllowedSender(origin: string | null, allowedOrigins: string): boolean {
  if (origin === null) return true;
  return allowedOrigins.split(",").some((s) => s.trim() === origin);
}

/** True when the Content-Length header already says the body is bigger than `max`. */
export function declaredTooLong(contentLength: string | null, max: number): boolean {
  if (!contentLength) return false;
  const n = Number(contentLength);
  return Number.isFinite(n) && n > max;
}
