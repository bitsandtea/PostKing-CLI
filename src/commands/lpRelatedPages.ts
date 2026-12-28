import { createClient } from "../client";

// Which pages may appear in the related-page cards at the bottom of a landing
// page's side pages.

function printError(err: unknown): void {
  const e = err as { response?: { data?: { error?: { message?: string } } }; message: string };
  console.error(`ERROR: ${e.response?.data?.error?.message ?? e.message}`);
}

interface RelatedPagesOptions {
  excludeSource?: string[];
  excludeFolder?: string[];
  excludePage?: string[];
  includeSource?: string[];
  includeFolder?: string[];
  includePage?: string[];
  reset?: boolean;
  json?: boolean;
}

interface RelatedPagesView {
  settings: { excludeSources: string[]; excludeFolders: string[]; excludePages: string[] };
  counts: Record<string, number>;
  folders: { folder: string; count: number }[];
}

function selection(sources?: string[], folders?: string[], pages?: string[]) {
  return sources?.length || folders?.length || pages?.length ? { sources, folders, pages } : undefined;
}

/** Shows the settings; with any change option, applies it first. */
export async function lpRelatedPagesCommand(slug: string, options: RelatedPagesOptions): Promise<void> {
  const exclude = selection(options.excludeSource, options.excludeFolder, options.excludePage);
  const include = selection(options.includeSource, options.includeFolder, options.includePage);
  const path = `/api/agent/v1/landing-pages/${slug}/related-pages`;
  const client = createClient();
  try {
    const res =
      exclude || include || options.reset
        ? await client.put(path, { exclude, include, reset: options.reset })
        : await client.get(path);
    const d = res.data as RelatedPagesView;
    if (options.json) { console.log(JSON.stringify(d, null, 2)); return; }
    const list = (values: string[]) => values.join(", ") || "(none)";
    console.log(`Excluded sources: ${list(d.settings.excludeSources)}`);
    console.log(`Excluded folders: ${list(d.settings.excludeFolders)}`);
    console.log(`Excluded pages:   ${list(d.settings.excludePages)}`);
    console.log(`Pages per source: ${list(Object.entries(d.counts).map(([source, n]) => `${source} ${n}`))}`);
    console.log(`Folders:          ${list(d.folders.map((f) => `${f.folder} (${f.count})`))}`);
  } catch (err) {
    printError(err);
    process.exit(1);
  }
}
