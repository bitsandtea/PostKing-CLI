import { createClient } from "../client";
import { getBrandId } from "../config";
import { extractApiError } from "../api-error";
import { formatRedirect } from "../lib/redirects";

function requireBrand(): string {
  const brandId = getBrandId();
  if (!brandId) {
    console.error("ERROR: No active brand set.");
    process.exit(1);
  }
  return brandId;
}

export async function redirectsCreateCommand(
  source: string,
  target: string | undefined,
  options: { status?: string; json?: boolean }
): Promise<void> {
  const status = options.status ? parseInt(options.status, 10) : undefined;
  if (status !== undefined && ![301, 302, 410].includes(status)) {
    console.error("ERROR: --status must be 301, 302 or 410.");
    process.exit(1);
  }
  if (status !== 410 && !target) {
    console.error("ERROR: <target> is required unless --status 410.");
    process.exit(1);
  }
  const client = createClient();
  const brandId = requireBrand();
  try {
    const res = await client.post(`/api/agent/v1/brands/${brandId}/redirects`, { source, target, status });
    if (options.json) { console.log(JSON.stringify(res.data, null, 2)); return; }
    console.log(`SUCCESS: Redirect saved: ${formatRedirect(res.data.redirect ?? {})}`);
  } catch (err) {
    console.error(`ERROR: ${extractApiError(err)}`);
    process.exit(1);
  }
}

export async function redirectsListCommand(options: {
  limit?: string;
  cursor?: string;
  contentType?: string;
  contentId?: string;
  json?: boolean;
}): Promise<void> {
  const client = createClient();
  const brandId = requireBrand();
  try {
    const res = await client.get(`/api/agent/v1/brands/${brandId}/redirects`, {
      params: {
        limit: options.limit,
        cursor: options.cursor,
        contentType: options.contentType,
        contentId: options.contentId,
      },
    });
    if (options.json) { console.log(JSON.stringify(res.data, null, 2)); return; }
    const rows: Array<Record<string, unknown>> = res.data.redirects ?? [];
    if (rows.length === 0) console.log("No redirects.");
    for (const r of rows) console.log(formatRedirect(r));
    if (res.data.nextCursor) console.log(`More: --cursor ${res.data.nextCursor}`);
  } catch (err) {
    console.error(`ERROR: ${extractApiError(err)}`);
    process.exit(1);
  }
}

export async function redirectsDeleteCommand(id: string): Promise<void> {
  const client = createClient();
  const brandId = requireBrand();
  try {
    await client.delete(`/api/agent/v1/brands/${brandId}/redirects/${id}`);
    console.log(`SUCCESS: Redirect ${id} deleted.`);
  } catch (err) {
    console.error(`ERROR: ${extractApiError(err)}`);
    process.exit(1);
  }
}
