/**
 * pking search-performance google-ai — Google AI Overviews + AI Mode clicks and
 * impressions from Google Search Console (feature 180).
 *
 * Thin wrapper over GET /api/agent/v1/brands/{brandId}/search-performance/google-ai
 * (PostKing types/search-performance-ai.ts GoogleAiSummary). No aggregation here.
 */

import { createClient } from "../client";
import { getBrandId } from "../config";
import { extractApiError } from "../api-error";

interface Metrics {
  clicks: number;
  impressions: number;
  ctr: number;
}

interface Totals {
  ai: Metrics;
  classic: Metrics;
  aiShareOfImpressions: number;
}

interface PageRow {
  page: string;
  aiImpressions: number;
  aiClicks: number;
  aiCtr: number;
  classicImpressions: number;
  classicClicks: number;
  aiShare: number;
  aiImpressionsDelta: number | null;
}

interface GoogleAiResponse {
  hasData: boolean;
  dataFloor: string;
  windowClampedToFloor: boolean;
  window: { from: string };
  totals: Totals;
  previousTotals: Totals;
  previousComparable: boolean;
  bySurface: Array<Metrics & { surface: string }>;
  topPages: PageRow[];
  probe: {
    probeCitedPages: number;
    gscAiPages: number;
    both: number;
    probeOnly: number;
    gscOnly: number;
    agreement: number | null;
    samples: { gscOnly: Array<{ page: string; aiImpressions?: number }> };
  };
}

export interface SearchGoogleAiOptions {
  brand?: string;
  days?: string;
  limit?: string;
  json?: boolean;
}

const fmtCount = (n: number): string =>
  n >= 1_000_000 ? (n / 1_000_000).toFixed(1) + "M" : n >= 1_000 ? (n / 1_000).toFixed(1) + "K" : String(n);
const fmtPct = (n: number | null | undefined, digits = 1): string =>
  n === null || n === undefined || Number.isNaN(n) ? "—" : `${(n * 100).toFixed(digits)}%`;
const truncate = (s: string, max: number): string => (s.length <= max ? s : s.slice(0, max - 1).trimEnd() + "…");
const fmtDelta = (n: number | null): string => (n === null ? "—" : `${n > 0 ? "+" : ""}${fmtCount(n)}`);

export async function searchGoogleAiCommand(options: SearchGoogleAiOptions): Promise<void> {
  const client = createClient();
  const brandId = options.brand ?? getBrandId();
  if (!brandId) {
    console.error("ERROR: No brand id supplied and no active brand set. Run 'pking brand list' or pass --brand <id>.");
    process.exit(1);
  }

  const params = new URLSearchParams();
  if (options.days) params.set("days", options.days);
  if (options.limit) params.set("limit", options.limit);

  try {
    const qs = params.toString() ? `?${params}` : "";
    const res = await client.get(`/api/agent/v1/brands/${brandId}/search-performance/google-ai${qs}`);
    if (options.json) {
      console.log(JSON.stringify(res.data, null, 2));
      return;
    }
    const d = res.data as GoogleAiResponse;

    console.log(`\nGoogle AI Overviews + AI Mode (Search Console) — from ${d.window.from}`);
    console.log(`(GET /api/agent/v1/brands/${brandId}/search-performance/google-ai)\n`);
    if (!d.hasData) {
      console.log(
        `No Google AI data yet. It needs a connected Search Console website property; Google serves AI data from ${d.dataFloor}.\n`
      );
      return;
    }
    if (d.windowClampedToFloor) console.log(`Window shortened to the data start (${d.dataFloor}).\n`);

    const p = d.previousTotals;
    const row = (label: string, cur: Metrics, prev: Metrics) =>
      `  ${label.padEnd(8)}  ${fmtCount(cur.clicks).padStart(8)}  ${fmtCount(cur.impressions).padStart(11)}  ${fmtPct(cur.ctr).padStart(7)}` +
      (d.previousComparable ? `   (prev ${fmtCount(prev.clicks)} clicks, ${fmtCount(prev.impressions)} impr.)` : "");
    console.log(`  ${"".padEnd(8)}  ${"CLICKS".padStart(8)}  ${"IMPRESSIONS".padStart(11)}  ${"CTR".padStart(7)}`);
    console.log(row("AI", d.totals.ai, p.ai));
    console.log(row("Classic", d.totals.classic, p.classic));
    console.log(`\n  AI share of impressions: ${fmtPct(d.totals.aiShareOfImpressions)}${d.previousComparable ? ` (prev ${fmtPct(p.aiShareOfImpressions)})` : " (no comparable previous period)"}\n`);

    if (d.bySurface.length > 0) {
      console.log("By surface:");
      for (const s of d.bySurface) {
        console.log(`  ${s.surface.padEnd(10)}  ${fmtCount(s.clicks).padStart(8)} clicks  ${fmtCount(s.impressions).padStart(9)} impr.`);
      }
      console.log("");
    }

    const limit = options.limit ? Math.max(1, parseInt(options.limit, 10) || 10) : 10;
    if (d.topPages.length > 0) {
      console.log("Top pages in AI answers:");
      console.log(`  ${"PAGE".padEnd(54)}  ${"AI IMPR".padStart(8)}  ${"AI CLICKS".padStart(9)}  ${"AI CTR".padStart(7)}  ${"AI SHARE".padStart(8)}  ${"Δ IMPR".padStart(8)}`);
      for (const r of d.topPages.slice(0, limit)) {
        console.log(
          `  ${truncate(r.page, 54).padEnd(54)}  ${fmtCount(r.aiImpressions).padStart(8)}  ${fmtCount(r.aiClicks).padStart(9)}  ${fmtPct(r.aiCtr).padStart(7)}  ${fmtPct(r.aiShare).padStart(8)}  ${fmtDelta(r.aiImpressionsDelta).padStart(8)}`
        );
      }
      console.log("");
    }

    const pr = d.probe;
    console.log("Our Google AI Overview probe vs Google's data:");
    console.log(
      `  probe cites ${pr.probeCitedPages} pages, Google shows ${pr.gscAiPages} pages in AI answers; both ${pr.both}, probe only ${pr.probeOnly}, Google only ${pr.gscOnly}  (agreement ${fmtPct(pr.agreement, 0)})\n`
    );
    console.log("Google gives no position or query breakdown for AI data.\n");
  } catch (err) {
    console.error(`ERROR: ${extractApiError(err)}`);
    process.exit(1);
  }
}
