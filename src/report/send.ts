// Sends a report to Prism's relay (relay/, a Cloudflare Worker), which opens the
// GitHub issue. No GitHub token or key is in Prism: the relay holds the App's key.

import type { ReportInput } from "../../relay/src/report";
import { repoLink } from "../repoLink";

/** The relay's address (relay/README.md). Empty = reporting off. */
export const REPORT_RELAY_URL = "https://prism-reports.hellovvn-spicetify-prism.workers.dev";

export type SendResult = { ok: true; number: number; url: string } | { ok: false; error: string };

/** Give up after this long, so the form never stays on "Sending…". */
export const SEND_TIMEOUT_MS = 20_000;

export async function sendReport(report: ReportInput): Promise<SendResult> {
  if (!REPORT_RELAY_URL) return { ok: false, error: "Reporting isn't set up yet. Please try again in a later version." };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const res = await fetch(`${REPORT_RELAY_URL}/report`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(report),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; number?: number; url?: string; error?: string } | null;
    if (res.ok && data?.ok && typeof data.number === "number") {
      return { ok: true, number: data.number, url: repoLink(data.url) ?? "" };
    }
    return { ok: false, error: data?.error ?? `Couldn't send the report (error ${res.status}). Please try again later.` };
  } catch {
    if (controller.signal.aborted) {
      return { ok: false, error: "Prism's report service didn't answer in time. Please try again later." };
    }
    return { ok: false, error: "Couldn't reach Prism's report service. Check your connection and try again." };
  } finally {
    clearTimeout(timer);
  }
}
