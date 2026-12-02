// The anonymous daily user count: Prism says "hello" to its relay once per
// Spotify start (GET /hello, relay/src/worker.ts). The relay counts distinct
// callers per day (relay/src/usage.ts: the IP is hashed with the day and kept
// 2 days). Nothing is sent but the request itself.
//
// Until 2026-12-01 this count came from fetching Prism's shared Last.fm key
// (GET /lastfm-key); Prism stopped using Last.fm when its API went paid.

import { REPORT_RELAY_URL } from "../report/send";

let said = false;

/** Says hello once per start (per bundle). Never throws. */
export function sayHello(): void {
  if (said || !REPORT_RELAY_URL) return;
  said = true;
  fetch(`${REPORT_RELAY_URL}/hello`).catch(() => {
    // Offline or relay down: just not counted today.
  });
}
