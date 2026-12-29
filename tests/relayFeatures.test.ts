import { describe, expect, it } from "vitest";
import {
  addReport,
  emptyFeatureDay,
  parseFeatureReport,
  readFeatures,
  recordFeatures,
  THEMES,
} from "../relay/src/features";
import { countUser, readUsage, type UsageKV } from "../relay/src/usage";
import { PLAYLIST_THEMES } from "../src/theme/playlistTheme";

function fakeKV() {
  const data = new Map<string, string>();
  const kv: UsageKV = {
    async get(key) {
      return data.get(key) ?? null;
    },
    async put(key, value) {
      data.set(key, value);
    },
  };
  return { kv, data };
}

const day1 = new Date("2026-11-27T10:00:00Z");

describe("relay feature counts", () => {
  it("keeps only known names and refuses odd numbers", () => {
    const ok = parseFeatureReport({
      counts: { grow: 2, merge: 0, "my playlist": 5 },
      settings: ["side_panel", "secret"],
      theme: "aurora",
      version: "0.1.2",
    });
    expect(ok).toEqual({ ok: true, report: { counts: { grow: 2 }, settings: ["side_panel"], theme: "aurora", version: "0.1.2" } });
    expect(parseFeatureReport({ counts: { grow: -1 } }).ok).toBe(false);
    expect(parseFeatureReport({ counts: { grow: 1.5 } }).ok).toBe(false);
    expect(parseFeatureReport({ counts: { grow: 10_000 } }).ok).toBe(false);
    expect(parseFeatureReport("hi").ok).toBe(false);
    // Older installs still send the removed "own_lastfm_key" setting: ignored, not refused.
    const old = parseFeatureReport({ settings: ["own_lastfm_key", "uses_tones"] });
    expect(old.ok && old.report.settings).toEqual(["uses_tones"]);
    const odd = parseFeatureReport({ theme: "<script>", version: "Spotify 1.2" });
    expect(odd.ok && odd.report).toMatchObject({ theme: "none", version: "unknown", counts: {}, settings: [] });
  });

  it("theme list matches Settings' themes", () => {
    expect([...THEMES]).toEqual(PLAYLIST_THEMES.map((t) => t.id));
  });

  it("adds a person's counts and settings once a day (repeats can't inflate them)", () => {
    const report = { counts: { grow: 1 }, settings: ["side_panel" as const], theme: "stars", version: "0.1.2" };
    let day = addReport(emptyFeatureDay(), report, true);
    day = addReport(day, report, false);
    expect(day).toEqual({
      sharing: 1,
      counts: { grow: 1 },
      settings: { side_panel: 1 },
      themes: { stars: 1 },
      versions: { "0.1.2": 1 },
    });
  });

  it("stores one record per day, counts each sender once, never stores the IP", async () => {
    const { kv, data } = fakeKV();
    const report = { counts: { merge: 1 }, settings: [], theme: "none", version: "0.1.2" };
    await recordFeatures(kv, report, "203.0.113.7", day1, "pepper");
    await recordFeatures(kv, report, "203.0.113.7", day1, "pepper");
    await recordFeatures(kv, report, "198.51.100.1", day1, "pepper");
    for (const [key, value] of data) {
      expect(key).not.toContain("203.0.113.7");
      expect(value).not.toContain("203.0.113.7");
    }
    const [today] = await readFeatures(kv, day1, 2);
    expect(today).toMatchObject({ day: "2026-11-27", sharing: 2, counts: { merge: 2 } });
  });

  it("counts a whole IPv6 /64 network as one sender", async () => {
    const { kv } = fakeKV();
    const report = { counts: { grow: 1 }, settings: [], theme: "none", version: "0.4.1" };
    await recordFeatures(kv, report, "2001:db8:1:2::1", day1, "pepper");
    await recordFeatures(kv, report, "2001:db8:1:2::2", day1, "pepper");
    const [today] = await readFeatures(kv, day1, 1);
    expect(today).toMatchObject({ sharing: 1, counts: { grow: 1 } });
  });

  it("counts a sender as one of the day's users, without counting anyone twice", async () => {
    const { kv } = fakeKV();
    const report = { counts: {}, settings: [], theme: "none", version: "0.3.0" };
    await countUser(kv, "203.0.113.7", day1, "pepper"); // said hello at Spotify start
    await recordFeatures(kv, report, "203.0.113.7", day1, "pepper");
    await recordFeatures(kv, report, "198.51.100.1", day1, "pepper"); // Spotify open since yesterday
    await recordFeatures(kv, report, "198.51.100.1", day1, "pepper");
    const [users] = await readUsage(kv, day1, 1);
    const [features] = await readFeatures(kv, day1, 1);
    expect(users.users).toBe(2);
    expect(features.sharing).toBe(2);
  });
});
