// Health checks for the tag LISTS themselves (not for one song's tags).
// They catch the redundancies found by hand on 2026-12-01: entries listed
// twice, synonyms pointing at a tag that gets thrown away, two genres merged
// by the plural rule, junk words that are also real genres...
// When one fails after a list change, see docs/tag-filters.md.

import { describe, expect, test } from "vitest";
import { canonicalTagName, EXTRA_GENRES, isKnownTag, KNOWN_TAG_NAMES, MOOD_TAGS, tagKey } from "../src/tags/knownTags";
import { MUSICBRAINZ_GENRES } from "../src/tags/musicbrainzGenres";
import {
  baseForm,
  cleanTags,
  JUNK_PATTERNS,
  JUNK_TAGS,
  NATIONALITIES,
  normalizeTagName,
  TAG_SYNONYMS,
  VIBE_WORDS,
} from "../src/tags/cleanTags";

const MUSICBRAINZ = new Set(MUSICBRAINZ_GENRES.split("\n").filter(Boolean).map(tagKey));
const repeated = (names: string[]) => names.filter((name, i) => names.findIndex((other) => tagKey(other) === tagKey(name)) !== i);
const base = (name: string) => normalizeTagName(name).split(" ").map(baseForm).join(" ");

describe("tag lists have no redundancies", () => {
  test("hand-made genres aren't already on the MusicBrainz list", () => {
    expect([...EXTRA_GENRES, ...MOOD_TAGS].filter((name) => MUSICBRAINZ.has(tagKey(name)))).toEqual([]);
  });
  test("no name is listed twice", () => {
    expect(repeated([...EXTRA_GENRES, ...MOOD_TAGS])).toEqual([]);
  });
  test("every synonym turns into a tag Prism keeps", () => {
    const lost = Object.values(TAG_SYNONYMS).filter((target) => !isKnownTag(target));
    expect(lost).toEqual([]);
  });
  test("no synonym's left side is also on the allowlist (it could never be seen there)", () => {
    const listed = new Set([...EXTRA_GENRES, ...MOOD_TAGS].map(tagKey));
    expect(Object.keys(TAG_SYNONYMS).filter((from) => listed.has(tagKey(from)))).toEqual([]);
  });
  test("the plural/spelling rule never merges two different known tags", () => {
    const byBase = new Map<string, string[]>();
    for (const name of KNOWN_TAG_NAMES) {
      if (name in TAG_SYNONYMS) continue; // merged on purpose ("electronica" -> "electronic")
      const key = base(name);
      const spellings = byBase.get(key) ?? [];
      if (!spellings.some((other) => tagKey(other) === tagKey(name))) spellings.push(name);
      byBase.set(key, spellings);
    }
    expect([...byBase.values()].filter((names) => names.length > 1)).toEqual([]);
  });
  test("junk words, nationalities and junk patterns never hit a real tag", () => {
    expect([...JUNK_TAGS].filter((name) => isKnownTag(name))).toEqual([]);
    expect([...NATIONALITIES].filter((name) => isKnownTag(name))).toEqual([]);
    expect(KNOWN_TAG_NAMES.filter((name) => JUNK_PATTERNS.some((pattern) => pattern.test(normalizeTagName(name))))).toEqual([]);
  });
  test("every title vibe word is a tag Prism keeps (others are dropped anyway)", () => {
    expect([...VIBE_WORDS].filter((name) => !isKnownTag(name))).toEqual([]);
  });
});

describe("one spelling per tag", () => {
  test("spaces and dashes don't make two tags", () => {
    for (const [a, b] of [["synthpop", "Synth-Pop"], ["kpop", "k pop"], ["lofi", "Lo-Fi"], ["postpunk", "post punk"]]) {
      expect(normalizeTagName(a)).toBe(normalizeTagName(b));
    }
    expect(normalizeTagName("synthpop")).toBe("synth pop"); // MusicBrainz writes "synth-pop"
  });
  test("tags not on the allowlist keep their own spelling", () => {
    expect(canonicalTagName("starlightcore")).toBe("starlightcore");
  });
  test("afrobeat and afrobeats stay two genres", () => {
    const tags = cleanTags([
      { name: "afrobeats", count: 100 },
      { name: "afrobeat", count: 50 },
    ]);
    expect(tags.map((t) => t.name)).toEqual(["afrobeats", "afrobeat"]);
  });
});
