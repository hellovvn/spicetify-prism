import { describe, expect, it } from "vitest";
import { generateKeyPairSync, createVerify } from "node:crypto";
import { buildIssue, closeCodeBlock, noIssueRefs, noLinks, noMentions, parseReport, LIMITS } from "../relay/src/report";
import { declaredTooLong, hashPepper, senderId } from "../relay/src/limits";
import { importPrivateKey, makeAppJwt } from "../relay/src/githubAuth";

const good = {
  kind: "bug",
  title: "Scan stuck at 0",
  fields: [
    { label: "What were you doing?", text: "Started a scan on Liked Songs" },
    { label: "What happened?", text: "It stayed at 0 of 250" },
  ],
  details: { Prism: "0.9.0", Screen: "scan" },
};

describe("parseReport", () => {
  it("accepts a normal report", () => {
    const r = parseReport(good);
    expect(r.ok).toBe(true);
  });

  it("rejects a wrong kind, missing title and non-objects", () => {
    expect(parseReport({ ...good, kind: "spam" }).ok).toBe(false);
    expect(parseReport({ ...good, title: 5 }).ok).toBe(false);
    expect(parseReport("hi").ok).toBe(false);
    expect(parseReport([good]).ok).toBe(false);
  });

  it("rejects reports where every answer is empty", () => {
    expect(parseReport({ ...good, fields: [{ label: "What happened?", text: "   " }] }).ok).toBe(false);
  });

  it("drops empty answers but keeps the rest", () => {
    const r = parseReport({ ...good, fields: [...good.fields, { label: "Anything else?", text: "" }] });
    expect(r.ok && r.report.fields.length).toBe(2);
  });

  it("enforces the size limits", () => {
    expect(parseReport({ ...good, title: "x".repeat(LIMITS.titleMax + 1) }).ok).toBe(false);
    expect(parseReport({ ...good, fields: [{ label: "A", text: "x".repeat(LIMITS.textMax + 1) }] }).ok).toBe(false);
    const many = Array.from({ length: LIMITS.fieldsMax + 1 }, (_, i) => ({ label: `Q${i}`, text: "a" }));
    expect(parseReport({ ...good, fields: many }).ok).toBe(false);
    expect(parseReport({ ...good, details: { Prism: 1 } }).ok).toBe(false);
  });

  it("puts a multi-line title on one line", () => {
    const r = parseReport({ ...good, title: "Scan\nstuck" });
    expect(r.ok && r.report.title).toBe("Scan stuck");
  });
});

describe("buildIssue", () => {
  it("makes the title, sections, details block and labels", () => {
    const r = parseReport(good);
    if (!r.ok) throw new Error(r.error);
    const issue = buildIssue(r.report);
    expect(issue.title).toBe("[Bug] Scan stuck at 0");
    expect(issue.body).toContain("### What happened?\n\nIt stayed at 0 of 250");
    expect(issue.body).toContain("Prism: 0.9.0");
    expect(issue.labels).toEqual(["bug", "from-prism"]);
  });

  it("never notifies anyone and can't break out of the details block", () => {
    const r = parseReport({
      kind: "idea",
      title: "Ping @hellovvn",
      fields: [{ label: "Idea", text: "cc @someone and email a@b.com" }],
      details: { Note: "```\n@x" },
    });
    if (!r.ok) throw new Error(r.error);
    const issue = buildIssue(r.report);
    expect(issue.title).not.toMatch(/@[a-z]/i);
    expect(issue.body).not.toMatch(/@[a-z]/i);
    expect(issue.body.match(/```/g)?.length).toBe(2); // only our own fence
  });
});

describe("noMentions", () => {
  it("leaves a lone @ alone", () => {
    expect(noMentions("meet @ 5")).toBe("meet @ 5");
  });

  it("defuses the HTML-entity and fullwidth forms of @", () => {
    for (const at of ["&#64;", "&#064;", "&#x40;", "&#X40;", "&commat;", "\uFF20"]) {
      expect(noMentions(`hi ${at}hellovvn`)).toBe(`hi ${at}\u200Bhellovvn`);
    }
    expect(noMentions("&commat; alone")).toBe("&commat; alone");
  });
});

describe("noIssueRefs", () => {
  it("defuses #123, owner/repo#123 and GH-123", () => {
    expect(noIssueRefs("see #12")).toBe("see #\u200B12");
    expect(noIssueRefs("hellovvn/spicetify-prism#7")).toBe("hellovvn/spicetify-prism#\u200B7");
    expect(noIssueRefs("like GH-42")).toBe("like GH-\u200B42");
  });

  it("leaves headings, colours and words alone", () => {
    expect(noIssueRefs("### Title #tag #fff")).toBe("### Title #tag #fff");
    expect(noIssueRefs("BGH-1x")).toBe("BGH-1x");
  });

  it("is applied to the title, answers and details", () => {
    const r = parseReport({
      kind: "bug",
      title: "Like #5",
      fields: [{ label: "What happened?", text: "same as owner/repo#9 and &#64;x" }],
      details: { Note: "#3" },
    });
    if (!r.ok) throw new Error(r.error);
    const issue = buildIssue(r.report);
    expect(issue.title).not.toMatch(/#\d/);
    expect(issue.body).not.toMatch(/#\d/);
    expect(issue.body).not.toMatch(/&#64;[a-z]/);
  });
});

describe("noLinks", () => {
  const Z = "\u200B";
  it("shows links, images and HTML as plain text", () => {
    expect(noLinks("![a](https://x.io/p.png)")).toBe(`![a]${Z}(https:${Z}//x.io/p.png)`);
    expect(noLinks("[a][b]")).toBe(`[a]${Z}[b]`);
    expect(noLinks("[b]: //x.io")).toBe(`[b]${Z}: //x.io`);
    expect(noLinks('<img src="p">')).toBe(`<${Z}img src="p">`);
    expect(noLinks("</details>")).toBe(`<${Z}/details>`);
    expect(noLinks("see WWW.x.io")).toBe(`see WWW${Z}.x.io`);
    expect(noLinks("_www.x.io_")).toBe(`_www${Z}.x.io_`);
  });

  it("can't be undone with a backslash", () => {
    expect(noLinks("\\[a](b)")).toBe(`\\[a]${Z}(b)`);
  });

  it("leaves ordinary text alone", () => {
    const text = "I <3 it, 5 < 6 [sometimes] at 10:30 (really)";
    expect(noLinks(text)).toBe(text);
  });

  it("is applied to the answers", () => {
    const r = parseReport({ ...good, fields: [{ label: "What happened?", text: "[x](https://github.com/a/b/issues/5)" }] });
    if (!r.ok) throw new Error(r.error);
    expect(buildIssue(r.report).body).not.toMatch(/\]\(|https:\/\//);
  });
});

describe("closeCodeBlock", () => {
  it("closes a block the text leaves open, with the same fence", () => {
    expect(closeCodeBlock("log:\n```\nline")).toBe("log:\n```\nline\n```");
    expect(closeCodeBlock("~~~~js\nline\n~~~")).toBe("~~~~js\nline\n~~~\n~~~~");
    expect(closeCodeBlock("```\n```js")).toBe("```\n```js\n```"); // "```js" can't close a block
  });

  it("keeps the fence's indent, so a block in a list is really closed", () => {
    expect(closeCodeBlock("- item\n  ```\n  x")).toBe("- item\n  ```\n  x\n  ```");
  });

  it("leaves closed blocks and ordinary text alone", () => {
    for (const text of ["plain", "```\na\n```", "```\na\n````", "```one line```", "a `code` word"]) {
      expect(closeCodeBlock(text)).toBe(text);
    }
  });

  it("keeps the details readable after an unclosed answer", () => {
    const r = parseReport({ ...good, fields: [{ label: "What happened?", text: "```\nerror" }] });
    if (!r.ok) throw new Error(r.error);
    expect(buildIssue(r.report).body).toContain("```\nerror\n```\n\n<details>");
  });
});

describe("rate-limit helpers", () => {
  it("keys IPv4 by the full address and IPv6 by its /64", () => {
    expect(senderId("203.0.113.7")).toBe("203.0.113.7");
    expect(senderId("2001:db8:85a3:12:1:2:3:4")).toBe("2001:db8:85a3:12::/64");
    expect(senderId("2001:DB8:85a3:0012:ffff::1")).toBe("2001:db8:85a3:12::/64");
    expect(senderId("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(senderId("::1")).toBe("0:0:0:0::/64");
    expect(senderId("::ffff:1.2.3.4")).toBe("0:0:0:0::/64");
    expect(senderId("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
    // two addresses in the same /64 are one sender
    expect(senderId("2001:db8:1:2::aaaa")).toBe(senderId("2001:db8:1:2:ffff:1:2:3"));
  });

  it("uses USAGE_PEPPER, else STATS_TOKEN", () => {
    expect(hashPepper({ USAGE_PEPPER: " p ", STATS_TOKEN: "t" })).toBe("p");
    expect(hashPepper({ USAGE_PEPPER: "  ", STATS_TOKEN: "t" })).toBe("t");
    expect(hashPepper({})).toBe("");
  });

  it("rejects a declared body size over the limit", () => {
    expect(declaredTooLong("20001", 20_000)).toBe(true);
    expect(declaredTooLong("20000", 20_000)).toBe(false);
    expect(declaredTooLong(null, 20_000)).toBe(false);
    expect(declaredTooLong("abc", 20_000)).toBe(false);
  });
});

describe("GitHub App JWT", () => {
  it("signs with a PKCS#1 key (GitHub's .pem format) and verifies", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs1", format: "pem" }).toString();
    expect(pem).toContain("BEGIN RSA PRIVATE KEY");

    const key = await importPrivateKey(pem);
    const jwt = await makeAppJwt("5928498", key, 1_700_000_000);
    const [h, p, s] = jwt.split(".");

    const payload = JSON.parse(Buffer.from(p, "base64url").toString());
    expect(payload).toEqual({ iat: 1_700_000_000 - 60, exp: 1_700_000_000 + 540, iss: "5928498" });

    const ok = createVerify("RSA-SHA256").update(`${h}.${p}`).verify(publicKey, Buffer.from(s, "base64url"));
    expect(ok).toBe(true);
  });

  it("also reads a PKCS#8 key", async () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    await expect(importPrivateKey(pem)).resolves.toBeDefined();
  });
});
