import { StoreError } from "./errors.js";
import type { NewSnippet } from "./types.js";

interface PostmanUrl {
  raw?: string;
  protocol?: string;
  host?: string[] | string;
  path?: string[] | string;
}

interface PostmanHeader {
  key?: string;
  value?: string;
  disabled?: boolean;
}

interface PostmanBody {
  mode?: string;
  raw?: string;
}

interface PostmanRequest {
  method?: string;
  url?: string | PostmanUrl;
  header?: PostmanHeader[];
  body?: PostmanBody;
}

interface PostmanItem {
  name?: string;
  request?: PostmanRequest;
  item?: PostmanItem[];
}

export interface PostmanCollection {
  info?: { name?: string };
  item?: PostmanItem[];
}

export interface PostmanImportResult {
  snippets: NewSnippet[];
  skipped: string[];
}

function displayUrl(url: string | PostmanUrl | undefined): string {
  if (url === undefined) return "";
  if (typeof url === "string") return url;
  if (url.raw !== undefined && url.raw.trim()) return url.raw.trim();
  const protocol = url.protocol ?? "https";
  const host = Array.isArray(url.host) ? url.host.join(".") : (url.host ?? "");
  const pathParts = Array.isArray(url.path) ? url.path.join("/") : (url.path ?? "");
  const suffix = pathParts ? `/${pathParts}` : "";
  return host ? `${protocol}://${host}${suffix}` : suffix;
}

function shellQuote(value: string): string {
  if (value.length === 0) return "''";
  if (/^[A-Za-z0-9_\-./:=@%+]+$/.test(value) && !value.includes(" ")) return value;
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export function postmanRequestToCurl(request: PostmanRequest): string {
  const method = (request.method ?? "GET").toUpperCase();
  const url = displayUrl(request.url);
  if (!url) {
    throw new StoreError("Postman request without URL", "invalid");
  }
  const parts = ["curl"];
  if (method !== "GET") parts.push("-X", method);
  parts.push(shellQuote(url));
  for (const header of request.header ?? []) {
    if (header.disabled === true) continue;
    if (!header.key) continue;
    parts.push("-H", shellQuote(`${header.key}: ${header.value ?? ""}`));
  }
  const raw = request.body?.raw;
  if (raw !== undefined && raw.trim() !== "") {
    parts.push("--data-raw", shellQuote(raw));
  }
  return parts.join(" ");
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function collect(
  items: PostmanItem[] | undefined,
  folders: string[],
  result: PostmanImportResult,
): void {
  for (const item of items ?? []) {
    if (Array.isArray(item.item)) {
      collect(item.item, [...folders, item.name ?? "dossier"], result);
      continue;
    }
    if (item.request === undefined) {
      result.skipped.push(item.name ?? "(sans nom)");
      continue;
    }
    let curl: string;
    try {
      curl = postmanRequestToCurl(item.request);
    } catch {
      result.skipped.push(item.name ?? "(sans nom)");
      continue;
    }
    const url = displayUrl(item.request.url);
    const method = (item.request.method ?? "GET").toUpperCase();
    const name = item.name?.trim() || `${method} ${url}`;
    const tags: string[] = ["postman", "api", method.toLowerCase()];
    for (const folder of folders) {
      const clean = slug(folder);
      if (clean && !tags.includes(clean)) tags.push(clean);
    }
    result.snippets.push({
      title: folders.length > 0 ? `${folders.join(" / ")} / ${name}` : name,
      content: curl,
      tags,
      language: "bash",
    });
  }
}

export function parsePostmanCollection(text: string): PostmanImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (err) {
    throw new StoreError(`Invalid Postman JSON: ${(err as Error).message}`, "invalid");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new StoreError("Invalid Postman collection: expected a JSON object", "invalid");
  }
  const collection = parsed as PostmanCollection;
  if (!Array.isArray(collection.item)) {
    throw new StoreError(
      'Not a Postman collection v2: the "item" array is missing. Export the collection as Collection v2.1.',
      "invalid",
    );
  }
  const result: PostmanImportResult = { snippets: [], skipped: [] };
  collect(collection.item, [], result);
  if (result.snippets.length === 0 && result.skipped.length === 0) {
    throw new StoreError("The Postman collection contains no request", "invalid");
  }
  return result;
}
