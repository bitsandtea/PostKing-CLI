import { test } from "node:test";
import assert from "node:assert/strict";
import { formatIndexStatus, indexCheckErrorMessage, type IndexListResponse } from "./index-status";

const row = (over: Partial<IndexListResponse["rows"][number]> = {}) => ({
  url: "https://x.com/a", contentType: "article", bucket: "indexed", coverageState: "Submitted and indexed",
  googleCanonical: "https://x.com/a", userCanonical: "https://x.com/a", lastCrawlAt: "2026-11-28T00:00:00Z",
  inspectedAt: "2026-11-29T00:00:00Z", lastError: null, ...over,
});

test("summary line, quota line and table", () => {
  const lines = formatIndexStatus({
    summary: { connected: true, total: 2, counts: { indexed: 1, crawled_not_indexed: 1, pending: 0 }, quota: { cap: 1500, usedToday: 4, resetsAt: "2026-11-30T08:00:00Z" } },
    rows: [row(), row({ url: "https://x.com/b", bucket: "other_canonical", coverageState: "Duplicate", googleCanonical: "https://x.com/c" })],
  });
  assert.equal(lines[0], "2 pages: 1 Indexed · 1 Seen, not indexed");
  assert.match(lines[1], /4\/1500/);
  assert.ok(lines.some((l) => l.includes("Google canonical: https://x.com/c")));
  assert.ok(!lines.some((l) => l.includes("Submitted and indexed")));
});

test("not connected short-circuits", () => {
  const lines = formatIndexStatus({ summary: { connected: false, total: 0, counts: {}, quota: null }, rows: [] });
  assert.equal(lines.length, 1);
  assert.match(lines[0], /No Google Search Console/);
});

test("check errors map to actionable text", () => {
  assert.match(indexCheckErrorMessage(404)!, /not a live published page/);
  assert.match(indexCheckErrorMessage(409)!, /Search Console/);
  assert.match(indexCheckErrorMessage(429, "2026-11-30T08:00:00Z")!, /2026-11-30T08:00:00Z/);
  assert.equal(indexCheckErrorMessage(500), null);
});
