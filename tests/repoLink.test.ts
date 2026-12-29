import { describe, expect, it } from "vitest";
import { repoLink } from "../src/repoLink";

describe("repoLink", () => {
  it("keeps links to Prism's own GitHub pages", () => {
    const url = "https://github.com/hellovvn/spicetify-prism/issues/33";
    expect(repoLink(url)).toBe(url);
  });
  it("refuses everything else", () => {
    for (const url of [
      "https://github.com/someone/else",
      "https://github.com/hellovvn/spicetify-prism-fake/x",
      "https://github.com/hellovvn/spicetify-prism/../../someone/else",
      "https://github.com.evil.example/hellovvn/spicetify-prism/",
      "http://github.com/hellovvn/spicetify-prism/",
      "javascript:alert(1)",
      "",
      undefined,
    ]) {
      expect(repoLink(url)).toBeNull();
    }
  });
});
