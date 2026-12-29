# Prism report relay

A tiny Cloudflare Worker. Prism sends bug reports and ideas to it, and it opens a
GitHub issue as the `prism-reports` GitHub App. The App's private key lives only here
(as a Cloudflare secret), never in Prism, so users need nothing.

```
Prism --POST /report--> relay (checks, rate limits) --GitHub App--> issue on GITHUB_REPO
Prism --GET /hello--> relay --> 204 (once per Spotify start: the anonymous user count)
Prism --POST /features--> relay (anonymous daily feature counts, src/features.ts)
you   --GET /usage (token)--> relay --> { ok: true, days: [{ day, users }], features: [...] }
```

Until 2026-12-01 the relay also handed out Prism's shared Last.fm key (GET /lastfm-key).
Last.fm's API went paid that day and Prism stopped using it. Old installs still call
/lastfm-key once per start: the relay still counts them, then answers 410 Gone.

- `src/report.ts`: checks the report and builds the issue (pure, tested in
  `tests/relayReport.test.ts`). `@mentions` and `#123` issue references are defused so a
  report never notifies anyone or links another issue. Links, images and HTML show as plain text.
- `src/githubAuth.ts`: the App's sign-in (JWT from the .pem key, then an installation token).
- `src/usage.ts`: the anonymous daily user count (pure, tested in `tests/relayUsage.test.ts`).
- `src/features.ts`: the anonymous daily feature counts (POST /features; tested in
  `tests/relayFeatures.test.ts`). Only names from its fixed lists are accepted; one JSON record
  per day (`features:<day>`), people sharing counted once each via a 2-day IP hash (`fseen:`).
  Switched-off users send nothing, so `npm run users` estimates them as users minus sharing.
- `src/limits.ts`: who a sender is for rate limits and counts (IPv4 address or IPv6 /64), which
  websites may send, the hash pepper.
- `src/worker.ts`: the HTTP endpoint, rate limits, GitHub calls.

Limits: 1 report per sender per minute (the `REPORT_BURST` Rate Limiting binding in
`wrangler.toml`), 3 per sender per hour and 50 per day in total (KV counters), 20 KB per
report. A sender = their IPv4 address or IPv6 /64 network. The KV counters are
read-then-write, so parallel requests could slip past them; the binding counts atomically,
so it stops such bursts. Without the binding only the KV counters apply. If KV fails (e.g.
its daily write quota ran out) /report answers 503 instead of posting unchecked.
Senders' IPs are only kept as a hash salted with the pepper (below) and the hour, for one hour.
`/report` and `/features` refuse requests from other websites (an `Origin` that isn't in
`ALLOWED_ORIGINS`). The counting endpoints allow 10 calls per sender per minute (the
`USAGE_BURST` binding); more aren't counted.
Feature counts (/features): only a sender's first send of the day is added, so repeats can't
inflate them.

**User count:** every Prism says `/hello` (old installs: `/lastfm-key`) once per Spotify start, so the relay counts
the distinct callers per UTC day. The IP is never stored: it is hashed with the day and a
secret pepper (`USAGE_PEPPER`, or `STATS_TOKEN` when that isn't set), and that hash expires after 2 days. Only one number per day is kept
(`users:<day>`). It's approximate: people sharing a network count once, someone whose IP
changes counts twice, and two first calls at the same moment can count as one. Without
`USAGE_PEPPER` or `STATS_TOKEN` nothing is counted.

Easiest: keep the token in `%USERPROFILE%\.prism\stats-token` (outside the repo) and run
`npm run users` (or `npm run users 90`) in the project folder. Or by hand in PowerShell
(`?days=` up to 90):

```powershell
$t = Read-Host "Stats token"; (irm https://prism-reports.hellovvn-spicetify-prism.workers.dev/usage -Headers @{ Authorization = "Bearer $t" }).days
```

## One-time setup

GitHub App (done 2026-11-25): `prism-reports`, App ID 5928498, permission Issues read and
write only, installed on spicetify-prism only (installation 185933361).

Cloudflare (run in this `relay` folder):

1. Make a free account at cloudflare.com, then sign in from the terminal:
   `npx wrangler login`
2. Make the rate-limit store and paste the printed `id` into `wrangler.toml`:
   `npx wrangler kv namespace create LIMITS`
3. Store the App's private key (the .pem GitHub downloaded) as a secret:
   `npx wrangler secret put GITHUB_PRIVATE_KEY < "C:\path\to\prism-reports.<date>.private-key.pem"`
   Then delete the .pem from Downloads (a new one can always be generated on GitHub).
4. (Was: Prism's Last.fm key as the secret LASTFM_APP_KEY. Not used since 2026-12-01; delete
   it with `npx wrangler secret delete LASTFM_APP_KEY`.)
5. Make a long random token for the user count (reading the count needs it; keep a copy in your
   password manager) and store it: `npx wrangler secret put STATS_TOKEN`
6. (Optional) A separate long random secret for hashing IPs, so the /usage password isn't also
   the pepper: `npx wrangler secret put USAGE_PEPPER`. Unset = `STATS_TOKEN` is used. Setting
   or changing it mid-day counts that day's users again (their hashes change).
7. Deploy: `npx wrangler deploy`. It prints the relay's address
   (`https://prism-reports.<account>.workers.dev`), which Prism will call.

## Changing things later

- **After pulling relay changes, redeploy** (`npx wrangler deploy`): e.g. the `REPORT_BURST`
  Rate Limiting binding (added 2026-12-03) only works once deployed. Its `namespace_id`
  ("1001") just has to be unique among the account's rate limiters. Same for `USAGE_BURST`
  ("1002", added 2026-12-29).

- **Switch to a private repo:** install the App on that repo too (GitHub, Settings,
  Applications, prism-reports, Configure), change `GITHUB_REPO`, `npx wrangler deploy`.
  Prism only opens links to this repo (`src/repoLink.ts`), so its "View on GitHub" button hides.
- **Turn reports off:** `REPORTS_ENABLED = "off"`, deploy. Prism shows the relay's message.
- **New key** (if the old one leaked): generate one on the App's page, repeat step 3,
  delete the old key on GitHub.
- **Logs:** `npx wrangler tail` shows errors live (never the report text).
