import { createClient } from "../client";
import { getBrandId } from "../config";
import { printWebUrl } from "../output";
import { extractApiError, printLanguageGateError, printCannibalizationGuardError } from "../api-error";
import { validateLanguageFlag } from "../constants";
import { pollOperation } from "../lib/operations";
import { printRedirect, validateRobots, withRedirectTo } from "../lib/redirects";

function requireBrand(): string {
  const brandId = getBrandId();
  if (!brandId) {
    console.error("ERROR: No active brand set. Run 'pking brand set <id>' first.");
    process.exit(1);
  }
  return brandId;
}

export async function blogsListCommand(options: { status?: string; json?: boolean }): Promise<void> {
  const client = createClient();
  const brandId = requireBrand();
  try {
    const res = await client.get(`/api/agent/v1/brands/${brandId}/blogs`);
    if (options.json) { console.log(JSON.stringify(res.data, null, 2)); return; }
    const publications: Array<{ id: string; title: string; languageCode?: string | null }> = res.data.publications ?? [];
    const articles = (res.data.blogs ?? res.data.articles ?? []).filter((a: { status: string }) =>
      options.status ? a.status === options.status : true
    );
    // BlogArticle has no languageCode column of its own — it inherits from its
    // parent publication via blogId. Look it up here rather than defaulting to
    // "en", so a pre-multilingual article (no parent match) prints honestly.
    const languageByPublicationId = new Map(publications.map((p) => [p.id, p.languageCode ?? null]));
    console.log(`\nPublications (${publications.length}):`);
    publications.forEach((p) =>
      console.log(`  ${p.id}  [${p.languageCode ?? "unset"}]  ${p.title}`)
    );
    console.log(`\nArticles (${articles.length}):`);
    articles.forEach((a: { id: string; postTitle?: string; title?: string; status: string; blogId?: string }) => {
      const language = a.blogId ? languageByPublicationId.get(a.blogId) ?? null : null;
      console.log(`  ${a.id}  [${a.status}]  [${language ?? "unset"}]  ${a.postTitle ?? a.title ?? ""}`);
    });
    printWebUrl(res.data);
  } catch (err) {
    console.error(`ERROR: ${extractApiError(err)}`);
    process.exit(1);
  }
}

export async function blogsCreateCommand(options: {
  title: string;
  description?: string;
  languageCode?: string;
}): Promise<void> {
  // Validate the flag before anything else — a bad code should fail with the
  // list of valid ones, not an auth error or a server 400.
  const languageCode = validateLanguageFlag(options.languageCode);
  const client = createClient();
  const brandId = requireBrand();
  try {
    const res = await client.post(`/api/agent/v1/brands/${brandId}/blogs`, {
      title: options.title,
      description: options.description,
      languageCode,
    });
    const blog = res.data.blog ?? res.data;
    console.log(`SUCCESS: Publication created. ID: ${blog?.id ?? blog?.blogId ?? res.data.id}`);
    if (blog?.languageCode) console.log(`Language: ${blog.languageCode}`);
  } catch (err) {
    if (printLanguageGateError(err, languageCode)) process.exit(1);
    console.error(`ERROR: ${extractApiError(err)}`);
    process.exit(1);
  }
}

export async function blogsGenerateCommand(options: {
  publication: string;
  topic: string;
  voice?: string;
  length?: string;
  keywords?: string;
  wait?: boolean;
  timeout?: string;
  language?: string;
  author?: string;
  force?: boolean;
}): Promise<void> {
  // Validate the flag before anything else — a bad code should fail with the
  // list of valid ones, not an auth error or a server 400.
  const language = validateLanguageFlag(options.language);
  const client = createClient();
  const brandId = requireBrand();
  try {
    const res = await client.post(
      `/api/agent/v1/brands/${brandId}/blogs/${options.publication}/generate`,
      {
        topic: options.topic,
        voiceProfileId: options.voice,
        targetLength: options.length ?? "medium",
        primaryKeywords: options.keywords ? options.keywords.split(",").map((s) => s.trim()) : undefined,
        language,
        authorId: options.author,
        forceCannibalization: options.force || undefined,
      }
    );
    const data = res.data ?? {};
    const blog = data.blog ?? data.article ?? null;
    const id = blog?.id ?? blog?.blogId ?? data.blogId ?? data.id;
    const title = blog?.postTitle ?? blog?.title ?? data.postTitle ?? data.title;
    console.log(`SUCCESS: Article generation started. ID: ${id ?? "(unknown)"}`);
    if (title) console.log(`Title: ${title}`);
    const statusUrl = id ? `/api/agent/v1/brands/${brandId}/blogs/${id}/status` : null;
    if (statusUrl) console.log(`Poll:  ${statusUrl}`);
    printWebUrl(res.data);

    if (options.wait && id) {
      const timeoutMs = Math.max(10, Number(options.timeout ?? "600")) * 1000;
      console.log(`\nWaiting for completion (timeout ${timeoutMs / 1000}s)…`);
      const result = await pollBlogStatus(client, brandId, id, timeoutMs);
      if (result.completed) {
        console.log(`DONE:  ${result.message ?? "Article ready."}`);
        console.log(`View:  pking blogs view ${id}`);
      } else {
        console.error(`TIMEOUT: still ${result.lastStatus ?? "running"} after ${timeoutMs / 1000}s. Check 'pking blogs status ${id}'.`);
        process.exit(1);
      }
    }
  } catch (err) {
    if (printCannibalizationGuardError(err)) process.exit(1);
    console.error(`ERROR: ${extractApiError(err)}`);
    process.exit(1);
  }
}

interface OperationStatus {
  status?: string;
  progress?: { current?: number; total?: number; message?: string };
  error?: string;
}

async function fetchBlogStatus(
  client: ReturnType<typeof createClient>,
  brandId: string,
  blogId: string
): Promise<OperationStatus | null> {
  const res = await client.get(`/api/agent/v1/brands/${brandId}/blogs/${blogId}/status`);
  return (res.data?.operationStatus ?? null) as OperationStatus | null;
}

async function pollBlogStatus(
  client: ReturnType<typeof createClient>,
  brandId: string,
  blogId: string,
  timeoutMs: number
): Promise<{ completed: boolean; message?: string; lastStatus?: string }> {
  const start = Date.now();
  let lastPrinted = "";
  let lastStatus: string | undefined;
  while (Date.now() - start < timeoutMs) {
    try {
      const op = await fetchBlogStatus(client, brandId, blogId);
      lastStatus = op?.status;
      const line = op?.progress?.message
        ? `  [${op.progress.current ?? "?"}/${op.progress.total ?? "?"}] ${op.progress.message}`
        : op?.status
        ? `  status: ${op.status}`
        : "  (no status yet)";
      if (line !== lastPrinted) {
        console.log(line);
        lastPrinted = line;
      }
      if (op?.status === "completed" || op?.status === "success") {
        return { completed: true, message: op?.progress?.message, lastStatus };
      }
      if (op?.status === "failed" || op?.status === "error") {
        console.error(`FAILED: ${op?.error ?? op?.progress?.message ?? "unknown error"}`);
        process.exit(1);
      }
    } catch {
      // transient — keep polling
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  return { completed: false, lastStatus };
}

export async function blogsStatusCommand(blogId: string, options: { json?: boolean } = {}): Promise<void> {
  const client = createClient();
  const brandId = requireBrand();
  try {
    const res = await client.get(`/api/agent/v1/brands/${brandId}/blogs/${blogId}/status`);
    if (options.json) { console.log(JSON.stringify(res.data, null, 2)); return; }
    const op = (res.data?.operationStatus ?? null) as OperationStatus | null;
    if (!op) {
      console.log(`No status recorded for ${blogId}.`);
      return;
    }
    console.log(`Status:   ${op.status ?? "(unknown)"}`);
    if (op.progress) {
      console.log(`Progress: ${op.progress.current ?? "?"}/${op.progress.total ?? "?"} ${op.progress.message ?? ""}`);
    }
    if (op.error) console.log(`Error:    ${op.error}`);
  } catch (err) {
    console.error(`ERROR: ${extractApiError(err)}`);
    process.exit(1);
  }
}

export async function blogsPublishCommand(
  articleId: string,
  options: { connections?: string }
): Promise<void> {
  const client = createClient();
  const brandId = requireBrand();
  try {
    const res = await client.post(
      `/api/agent/v1/brands/${brandId}/blogs/${articleId}/publish`,
      {
        connectionIds: options.connections
          ? options.connections.split(",").map((s) => s.trim())
          : undefined,
      }
    );
    console.log(`SUCCESS: Publish requested for article ${articleId}.`);
    printWebUrl(res.data);
    if (res.data?.checkoutUrl) {
      console.log(`-> Upgrade: ${res.data.checkoutUrl}`);
    }
  } catch (err) {
    console.error(`ERROR: ${extractApiError(err)}`);
    process.exit(1);
  }
}

export async function blogsViewCommand(articleId: string, options: { json?: boolean } = {}): Promise<void> {
  const client = createClient();
  const brandId = requireBrand();
  try {
    const res = await client.get(`/api/agent/v1/brands/${brandId}/blogs/${articleId}`);
    if (options.json) { console.log(JSON.stringify(res.data, null, 2)); return; }
    const a = res.data.blog ?? res.data.article ?? res.data;
    console.log(`\n[${a.id}] ${a.postTitle ?? a.title}`);
    console.log(`Status:  ${a.status}`);
    // languageCode is inherited from the parent publication and can be null
    // for a pre-multilingual publication — render that honestly, not "en".
    console.log(`Language: ${a.languageCode ?? "(unset — pre-multilingual publication)"}`);
    console.log(`Slug:    ${a.postSlug ?? a.slug ?? a.postUrl ?? "(none)"}`);
    console.log(`Excerpt: ${a.postExcerpt ?? ""}`);
    console.log(`\n${(a.postText ?? "").slice(0, 3000)}`);
    printWebUrl(res.data);
  } catch (err) {
    console.error(`ERROR: ${extractApiError(err)}`);
    process.exit(1);
  }
}

export async function blogsDeleteCommand(articleId: string, options: { redirectTo?: string } = {}): Promise<void> {
  const client = createClient();
  const brandId = requireBrand();
  try {
    const res = await client.delete(
      withRedirectTo(`/api/agent/v1/brands/${brandId}/blogs/${articleId}`, options.redirectTo)
    );
    console.log(`SUCCESS: Article ${articleId} deleted.`);
    printRedirect(res.data);
  } catch (err) {
    console.error(`ERROR: ${extractApiError(err)}`);
    process.exit(1);
  }
}

/** Unpublish (status -> draft) and/or set robots on an article. */
export async function blogsEditCommand(
  articleId: string,
  options: { unpublish?: boolean; robots?: string; redirectTo?: string }
): Promise<void> {
  const robots = validateRobots(options.robots);
  if (!options.unpublish && robots === undefined) {
    console.error("ERROR: Nothing to update. Pass --unpublish and/or --robots.");
    process.exit(1);
  }
  const client = createClient();
  const brandId = requireBrand();
  try {
    const res = await client.patch(`/api/agent/v1/brands/${brandId}/blogs/${articleId}`, {
      status: options.unpublish ? "draft" : undefined,
      robots,
      redirectTo: options.unpublish ? options.redirectTo : undefined,
    });
    console.log(`SUCCESS: Article ${articleId} updated.`);
    if (options.unpublish) printRedirect(res.data);
  } catch (err) {
    console.error(`ERROR: ${extractApiError(err)}`);
    process.exit(1);
  }
}

export async function blogsRefreshCommand(
  blogId: string,
  options: {
    briefId?: string;
    topic?: string;
    instructions?: string;
    wait?: boolean;
    json?: boolean;
  }
): Promise<void> {
  const client = createClient();
  const brandId = requireBrand();
  try {
    const res = await client.post(`/api/agent/v1/brands/${brandId}/blogs/${blogId}/refresh`, {
      briefId: options.briefId,
      topic: options.topic,
      instructions: options.instructions,
    });
    if (options.json) { console.log(JSON.stringify(res.data, null, 2)); return; }
    console.log(`SUCCESS: Refresh started for article ${blogId}.`);
    if (res.data.operationId) {
      if (options.wait !== false) {
        await pollOperation(client, brandId, res.data.operationId, { label: "Refresh article" });
      } else {
        console.log(`Operation: ${res.data.operationId}`);
      }
    }
    printWebUrl(res.data);
  } catch (err) {
    console.error(`ERROR: ${extractApiError(err)}`);
    process.exit(1);
  }
}
