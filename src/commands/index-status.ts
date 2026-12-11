/**
 * pking search-performance index-status / index-check — Google index status
 * for published pages (feature 165). Statuses come from Google Search Console
 * URL Inspection; checks run automatically across the day (cap 1,500 per
 * property per day, resets midnight Pacific). `index-check` spends one check.
 *
 *   index-status → GET  /api/agent/v1/brands/{brandId}/search-performance/index-status
 *   index-check  → POST /api/agent/v1/brands/{brandId}/search-performance/index-status/check
 */

import axios from "axios";
import { createClient } from "../client";
import { getBrandId } from "../config";
import { extractApiError } from "../api-error";

export interface IndexRow {
  url: string;
  contentType: string;
  bucket: string;
  coverageState: string | null;
  googleCanonical: string | null;
  userCanonical: string | null;
  lastCrawlAt: string | null;
  inspectedAt: string | null;
  lastError: string | null;
}

export interface IndexQuota {
  cap: number;
  usedToday: number;
  resetsAt: string;
}

export interface IndexListResponse {
  summary: {
    connected: boolean;
    total: number;
    counts: Record<string, number>;
    quota: IndexQuota | null;
  };
  rows: IndexRow[];
}

const BUCKET_LABELS: Record<string, string> = {
  pending: "Waiting for first check",
  indexed: "Indexed",
  noindex_intended: "Hidden on purpose",
  blocked: "Blocked from Google",
  page_error: "Google can't load it",
  other_canonical: "Google picked another URL",
  crawled_not_indexed: "Seen, not indexed",
  discovered_not_crawled: "Found, not visited yet",
  unknown_to_google: "Google hasn't found it",
  outside_property: "Not in your Search Console",
  error: "Check failed",
};

export const INDEX_BUCKETS = Object.keys(BUCKET_LABELS);
export const INDEX_CONTENT_TYPES = ["article", "category", "side_page", "landing_page", "blog_index"];

function requireBrand(brandArg?: string): string {
  const id = brandArg ?? getBrandId();
  if (!id) {
    console.error("ERROR: No brand id supplied and no active brand set. Run 'pking brand list' or pass --brand <id>.");
    process.exit(1);
  }
  return id;
}

function day(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "—";
}

function pad(s: string, n: number): string {
  return s.length >= n ? s : s + " ".repeat(n - s.length);
}

/** Pure formatter: one summary line, a quota line, then a compact table. */
export function formatIndexStatus(data: IndexListResponse): string[] {
  const { summary, rows } = data;
  const lines: string[] = [];
  if (!summary.connected) {
    lines.push("No Google Search Console connection is active for this brand, so no pages are being inspected.");
    return lines;
  }
  const counts = Object.entries(summary.counts)
    .filter(([, n]) => n > 0)
    .map(([b, n]) => `${n} ${BUCKET_LABELS[b] ?? b}`);
  lines.push(`${summary.total} pages: ${counts.length ? counts.join(" · ") : "none"}`);
  if (summary.quota) {
    lines.push(`Checks today: ${summary.quota.usedToday}/${summary.quota.cap} (resets ${summary.quota.resetsAt})`);
  }
  if (rows.length === 0) {
    lines.push("", "No pages match.");
    return lines;
  }
  lines.push("");
  const urlW = Math.min(70, Math.max(3, ...rows.map((r) => r.url.length)));
  const statusW = Math.max(6, ...rows.map((r) => (BUCKET_LABELS[r.bucket] ?? r.bucket).length));
  lines.push(`${pad("URL", urlW)}  ${pad("STATUS", statusW)}  ${pad("CHECKED", 10)}  LAST CRAWL`);
  for (const r of rows) {
    const url = r.url.length > urlW ? r.url.slice(0, urlW - 1) + "…" : r.url;
    lines.push(`${pad(url, urlW)}  ${pad(BUCKET_LABELS[r.bucket] ?? r.bucket, statusW)}  ${pad(day(r.inspectedAt), 10)}  ${day(r.lastCrawlAt)}`);
    if (r.coverageState && r.bucket !== "indexed") lines.push(`${" ".repeat(urlW + 2)}${r.coverageState}`);
    if (r.googleCanonical && r.googleCanonical !== r.userCanonical) lines.push(`${" ".repeat(urlW + 2)}Google canonical: ${r.googleCanonical}`);
    if (r.lastError) lines.push(`${" ".repeat(urlW + 2)}Error: ${r.lastError}`);
  }
  return lines;
}

export interface IndexStatusOptions {
  brand?: string;
  bucket?: string;
  contentType?: string;
  url?: string;
  limit?: string;
  offset?: string;
  json?: boolean;
}

/** Wraps GET /api/agent/v1/brands/{brandId}/search-performance/index-status */
export async function searchPerformanceIndexStatusCommand(options: IndexStatusOptions): Promise<void> {
  const client = createClient();
  const brandId = requireBrand(options.brand);
  if (options.bucket && !INDEX_BUCKETS.includes(options.bucket)) {
    console.error(`ERROR: --bucket must be one of: ${INDEX_BUCKETS.join(", ")}`);
    process.exit(1);
  }
  if (options.contentType && !INDEX_CONTENT_TYPES.includes(options.contentType)) {
    console.error(`ERROR: --content-type must be one of: ${INDEX_CONTENT_TYPES.join(", ")}`);
    process.exit(1);
  }
  const params = new URLSearchParams();
  if (options.bucket) params.set("bucket", options.bucket);
  if (options.contentType) params.set("contentType", options.contentType);
  if (options.url) params.set("url", options.url);
  if (options.limit) params.set("limit", options.limit);
  if (options.offset) params.set("offset", options.offset);
  try {
    const qs = params.toString() ? `?${params}` : "";
    const res = await client.get(`/api/agent/v1/brands/${brandId}/search-performance/index-status${qs}`);
    if (options.json) {
      console.log(JSON.stringify(res.data, null, 2));
      return;
    }
    console.log("");
    for (const line of formatIndexStatus(res.data as IndexListResponse)) console.log(line);
    console.log("");
  } catch (err) {
    console.error(`ERROR: ${extractApiError(err)}`);
    process.exit(1);
  }
}

export interface IndexCheckOptions {
  brand?: string;
  json?: boolean;
}

/** Maps the check endpoint's error outcomes to actionable text; null when unrecognised. */
export function indexCheckErrorMessage(status: number | undefined, resetsAt?: string): string | null {
  if (status === 404) return "That URL is not a live published page of this brand. Use the exact URL from 'pking search-performance index-status'.";
  if (status === 409) return "No active Google Search Console connection for this brand. Connect one in the dashboard, then retry.";
  if (status === 429) return `Daily URL Inspection limit reached for this property. Checks resume at ${resetsAt ?? "midnight Pacific time"}.`;
  return null;
}

/** Wraps POST /api/agent/v1/brands/{brandId}/search-performance/index-status/check (spends 1 daily check) */
export async function searchPerformanceIndexCheckCommand(url: string, options: IndexCheckOptions): Promise<void> {
  const client = createClient();
  const brandId = requireBrand(options.brand);
  try {
    const res = await client.post(`/api/agent/v1/brands/${brandId}/search-performance/index-status/check`, { url });
    if (options.json) {
      console.log(JSON.stringify(res.data, null, 2));
      return;
    }
    const row = (res.data as { row: IndexRow }).row;
    console.log("");
    console.log(`${row.url}`);
    console.log(`Status:     ${BUCKET_LABELS[row.bucket] ?? row.bucket}${row.coverageState ? ` (${row.coverageState})` : ""}`);
    console.log(`Checked:    ${row.inspectedAt ?? "—"}`);
    console.log(`Last crawl: ${row.lastCrawlAt ?? "—"}`);
    if (row.googleCanonical && row.googleCanonical !== row.userCanonical) console.log(`Google canonical: ${row.googleCanonical}`);
    if (row.lastError) console.log(`Error: ${row.lastError}`);
    console.log("");
  } catch (err) {
    if (axios.isAxiosError(err)) {
      const resetsAt = (err.response?.data as { resetsAt?: string } | undefined)?.resetsAt;
      const msg = indexCheckErrorMessage(err.response?.status, resetsAt);
      if (msg) {
        console.error(`ERROR: ${msg}`);
        process.exit(1);
      }
    }
    console.error(`ERROR: ${extractApiError(err)}`);
    process.exit(1);
  }
}
