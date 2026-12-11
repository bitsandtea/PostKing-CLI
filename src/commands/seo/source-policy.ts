import { createClient } from "../../client";
import { requireBrand, printError } from "./shared";

/**
 * Source link policy — which sites SEO articles may link to.
 *
 * "Primary sources" = original publishers: government/regulator sites,
 * universities and journals, original-research publishers, standards bodies,
 * a major platform's own docs, and the brand's own pages. Competitors, other
 * vendors, marketplaces, user posts and video sites are never linked.
 * Changing the policy affects future briefs, articles and refreshes only.
 */
interface SourcePolicy {
  primarySourcesOnly: boolean;
  allowDomains: string[];
  blockDomains: string[];
}

const splitList = (raw: string): string[] => raw.split(",").map((s) => s.trim()).filter(Boolean);

function renderPolicy(policy: SourcePolicy, competitorDomains: string[]): void {
  console.log(`Only link to primary sources: ${policy.primarySourcesOnly ? "ON" : "OFF"}`);
  console.log(`Always allow (${policy.allowDomains.length}): ${policy.allowDomains.join(", ") || "-"}`);
  console.log(`Never link (${policy.blockDomains.length}): ${policy.blockDomains.join(", ") || "-"}`);
  console.log(`Competitors, always blocked (${competitorDomains.length}): ${competitorDomains.join(", ") || "-"}`);
}

export async function seoSourcesCommand(options: { brand?: string; check?: string; json?: boolean }): Promise<void> {
  const client = createClient();
  const brandId = options.brand ?? requireBrand();
  try {
    const url = `/api/agent/v1/brands/${brandId}/seo/source-policy`;
    if (options.check) {
      const res = await client.get(`${url}?url=${encodeURIComponent(options.check)}`);
      if (options.json) { console.log(JSON.stringify(res.data, null, 2)); return; }
      const v = res.data as { url: string; allowed: boolean; reason: string; host: string | null };
      console.log(`\n${v.allowed ? "ALLOWED" : "BLOCKED"}  ${v.url}  (${v.reason}${v.host ? `, ${v.host}` : ""})\n`);
      return;
    }
    const res = await client.get(url);
    if (options.json) { console.log(JSON.stringify(res.data, null, 2)); return; }
    const { policy, competitorDomains } = res.data as { policy: SourcePolicy; competitorDomains: string[] };
    console.log(`\nSource link policy for brand ${brandId}:`);
    renderPolicy(policy, competitorDomains);
    console.log("\nChange with: pking seo sources set [--on|--off] [--allow a.com,b.com] [--block c.com]\n");
  } catch (err) {
    printError(err);
    process.exit(1);
  }
}

export async function seoSourcesSetCommand(
  options: { brand?: string; on?: boolean; off?: boolean; allow?: string; block?: string; json?: boolean }
): Promise<void> {
  const brandId = options.brand ?? requireBrand();
  if (options.on && options.off) {
    console.error("ERROR: Pass either --on or --off, not both.");
    process.exit(1);
  }
  const body: Partial<SourcePolicy> = {};
  if (options.on) body.primarySourcesOnly = true;
  if (options.off) body.primarySourcesOnly = false;
  if (options.allow !== undefined) body.allowDomains = splitList(options.allow);
  if (options.block !== undefined) body.blockDomains = splitList(options.block);
  if (Object.keys(body).length === 0) {
    console.error("ERROR: Pass at least one of --on, --off, --allow <domains>, --block <domains>.");
    process.exit(1);
  }

  const client = createClient();
  try {
    const res = await client.put(`/api/agent/v1/brands/${brandId}/seo/source-policy`, body);
    if (options.json) { console.log(JSON.stringify(res.data, null, 2)); return; }
    const { policy, competitorDomains } = res.data as { policy: SourcePolicy; competitorDomains: string[] };
    console.log("\nSUCCESS: Source link policy saved (applies to future briefs, articles and refreshes).");
    renderPolicy(policy, competitorDomains);
    console.log("");
  } catch (err) {
    printError(err);
    process.exit(1);
  }
}
