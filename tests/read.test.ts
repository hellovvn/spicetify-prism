// Unit tests for readAllPages (src/spotify/read.ts): Spotify's paged lists.
// Run with: npm test

import { describe, expect, test, vi } from "vitest";
import { readAllPages } from "../src/spotify/read";

// A fake list of `total` items that sends at most `cap` per page.
function fakeList(total: number, cap = Infinity, withTotal = true) {
  const all = Array.from({ length: total }, (_, i) => i);
  return vi.fn(async (offset: number, limit: number) => {
    const items = all.slice(offset, offset + Math.min(limit, cap));
    return withTotal ? { items, totalLength: total } : { items };
  });
}

describe("readAllPages", () => {
  test("a short list comes in one request", async () => {
    const read = fakeList(227);
    expect(await readAllPages(read, 10000)).toHaveLength(227);
    expect(read).toHaveBeenCalledTimes(1);
  });

  test("a long list is read page by page, in order", async () => {
    const read = fakeList(25);
    expect(await readAllPages(read, 10)).toEqual(Array.from({ length: 25 }, (_, i) => i));
    expect(read.mock.calls.map((c) => c[0])).toEqual([0, 10, 20]);
  });

  test("Spotify sending smaller pages than asked still gets everything", async () => {
    expect(await readAllPages(fakeList(250, 100), 10000)).toHaveLength(250);
  });

  test("without totalLength, a short page is the last", async () => {
    const read = fakeList(15, Infinity, false);
    expect(await readAllPages(read, 10)).toHaveLength(15);
    expect(read).toHaveBeenCalledTimes(2);
  });

  test("an empty or missing answer ends it (never loops)", async () => {
    expect(await readAllPages(async () => null, 10)).toEqual([]);
    expect(await readAllPages(async () => ({ items: [], totalLength: 50 }), 10)).toEqual([]);
  });
});
