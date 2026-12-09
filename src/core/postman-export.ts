import { parseCurl, type CurlRequest } from "./curl.js";
import type { Snippet } from "./types.js";

interface PostmanHeader {
  key: string;
  value: string;
}

interface PostmanUrl {
  raw: string;
  protocol?: string;
  host?: string[];
  path?: string[];
  query?: Array<{ key: string; value: string }>;
}

interface PostmanBody {
  mode: "raw";
  raw: string;
  options?: { raw: { language: string } };
}

interface PostmanRequest {
  method: string;
  header: PostmanHeader[];
  url: PostmanUrl;
  body?: PostmanBody;
}

interface PostmanItem {
  name: string;
  request: PostmanRequest;
}

interface PostmanFolder {
  name: string;
  item: PostmanItem[];
}

export interface PostmanCollectionOut {
  info: { name: string; schema: string; exporter: string };
  item: Array<PostmanItem | PostmanFolder>;
}

export const POSTMAN_SCHEMA = "https://schema.getpostman.com/json/collection/v2.1.0/collection.json";

function buildUrl(raw: string): PostmanUrl {
  const url: PostmanUrl = { raw };
  try {
    const parsed = new URL(raw);
    url.protocol = parsed.protocol.replace(":", "");
    url.host = parsed.hostname.split(".");
    const path = parsed.pathname.replace(/^\//, "");
    if (path) url.path = path.split("/");
    const query: Array<{ key: string; value: string }> = [];
    parsed.searchParams.forEach((value, key) => query.push({ key, value }));
    if (query.length > 0) url.query = query;
  } catch {
    return url;
  }
  return url;
}

export function curlRequestToItem(name: string, request: CurlRequest): PostmanItem {
  const item: PostmanItem = {
    name,
    request: {
      method: request.method,
      header: request.headers.map((h) => ({ key: h.name, value: h.value })),
      url: buildUrl(request.url),
    },
  };
  if (request.data !== undefined) {
    const language = request.data.trimStart().startsWith("{") || request.data.trimStart().startsWith("[")
      ? "json"
      : "text";
    item.request.body = { mode: "raw", raw: request.data, options: { raw: { language } } };
  }
  return item;
}

export function snippetToPostmanItem(snippet: Snippet): PostmanItem | undefined {
  const request = parseCurl(snippet.content.trim());
  if (request === undefined) return undefined;
  return curlRequestToItem(snippet.title, request);
}

export interface ExportOptions {
  name?: string | undefined;
  groupByTag?: boolean | undefined;
}

const IGNORED_FOLDER_TAGS = new Set(["curl", "api", "postman", "get", "post", "put", "patch", "delete", "head", "options"]);

function looksLikeHost(tag: string): boolean {
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(tag) || tag.includes("://") || /:\d+$/.test(tag);
}

function folderTagFor(snippet: Snippet): string | undefined {
  return snippet.tags.find(
    (tag) =>
      !IGNORED_FOLDER_TAGS.has(tag) &&
      !looksLikeHost(tag) &&
      tag !== snippet.language,
  );
}

export function snippetsToPostmanCollection(
  snippets: Snippet[],
  options: ExportOptions = {},
): { collection: PostmanCollectionOut; skipped: Snippet[]; requestCount: number } {
  const items: Array<PostmanItem | PostmanFolder> = [];
  const skipped: Snippet[] = [];
  const folders = new Map<string, PostmanFolder>();

  for (const snippet of snippets) {
    let item: PostmanItem | undefined;
    try {
      item = snippetToPostmanItem(snippet);
    } catch {
      item = undefined;
    }
    if (item === undefined) {
      skipped.push(snippet);
      continue;
    }
    if (options.groupByTag === false) {
      items.push(item);
      continue;
    }
    const folderTag = folderTagFor(snippet);
    const folderName = folderTag ?? (snippet.language ?? "snippets");
    const existing = folders.get(folderName);
    if (existing !== undefined) {
      existing.item.push(item);
    } else {
      const folder: PostmanFolder = { name: folderName, item: [item] };
      folders.set(folderName, folder);
      items.push(folder);
    }
  }

  let requestCount = 0;
  for (const entry of items) {
    requestCount += "request" in entry ? 1 : entry.item.length;
  }
  return {
    collection: {
      info: {
        name: options.name ?? "deugal snippets",
        schema: POSTMAN_SCHEMA,
        exporter: "deugal",
      },
      item: items,
    },
    skipped,
    requestCount,
  };
}

export function serializePostmanCollection(collection: PostmanCollectionOut): string {
  return `${JSON.stringify(collection, null, 2)}\n`;
}
