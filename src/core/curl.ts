import { StoreError } from "./errors.js";
import type { NewSnippet } from "./types.js";

export interface CurlRequest {
  method: string;
  url: string;
  headers: Array<{ name: string; value: string }>;
  data?: string;
}

const METHOD_FLAGS = new Set(["-X", "--request"]);
const DATA_FLAGS = new Set(["-d", "--data", "--data-raw", "--data-binary", "--data-ascii"]);

function tokenize(input: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let started = false;
  const push = (): void => {
    if (started) {
      tokens.push(current);
      current = "";
      started = false;
    }
  };
  for (let i = 0; i < input.length; i++) {
    const char = input[i]!;
    if (quote === "'") {
      if (char === "'") quote = null;
      else current += char;
      started = true;
      continue;
    }
    if (quote === '"') {
      if (char === "\\" && i + 1 < input.length) {
        const next = input[i + 1]!;
        current += next === "n" ? "\n" : next === "t" ? "\t" : next;
        i += 1;
      } else if (char === '"') {
        quote = null;
      } else {
        current += char;
      }
      started = true;
      continue;
    }
    if (char === "\\" && i + 1 < input.length) {
      const next = input[i + 1]!;
      if (next === "\n" || next === "\r") {
        i += next === "\r" && input[i + 2] === "\n" ? 2 : 1;
        push();
        continue;
      }
      current += next;
      started = true;
      i += 1;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      started = true;
      continue;
    }
    if (/\s/.test(char)) {
      push();
      continue;
    }
    current += char;
    started = true;
  }
  if (quote !== null) {
    throw new StoreError("Invalid curl command: a quote is not closed", "invalid");
  }
  push();
  return tokens;
}

export function parseCurl(command: string): CurlRequest {
  const normalized = command.replace(/\r\n/g, "\n").trim();
  const tokens = tokenize(normalized);
  if (tokens.length === 0 || tokens[0] !== "curl") {
    throw new StoreError('Not a curl command: it must start with "curl"', "invalid");
  }
  const request: CurlRequest = { method: "", url: "", headers: [] };
  let explicitMethod: string | undefined;
  const headers: Array<{ name: string; value: string }> = [];
  const dataParts: string[] = [];

  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token === "--url" || token === "-H" || token === "--header" || token === "-u" || token === "--user") {
      const value = tokens[i + 1];
      if (value === undefined) {
        throw new StoreError(`Missing value after "${token}"`, "invalid");
      }
      if (token === "-H" || token === "--header") {
        const colon = value.indexOf(":");
        if (colon > 0) {
          headers.push({ name: value.slice(0, colon).trim(), value: value.slice(colon + 1).trim() });
        }
      } else if (token === "-u" || token === "--user") {
        const [user, password] = value.split(":", 2);
        const encoded = Buffer.from(`${user ?? ""}:${password ?? ""}`).toString("base64");
        headers.push({ name: "Authorization", value: `Basic ${encoded}` });
      } else {
        request.url = value;
      }
      i += 1;
      continue;
    }
    if (METHOD_FLAGS.has(token)) {
      const value = tokens[i + 1];
      if (value === undefined) throw new StoreError(`Missing value after "${token}"`, "invalid");
      explicitMethod = value.toUpperCase();
      i += 1;
      continue;
    }
    if (DATA_FLAGS.has(token)) {
      const value = tokens[i + 1];
      if (value === undefined) throw new StoreError(`Missing value after "${token}"`, "invalid");
      dataParts.push(value);
      i += 1;
      continue;
    }
    if (token.startsWith("--data=")) {
      dataParts.push(token.slice("--data=".length));
      continue;
    }
    if (token.startsWith("-H") && token.length > 2) {
      const value = token.slice(2).replace(/^['"]|['"]$/g, "");
      const colon = value.indexOf(":");
      if (colon > 0) headers.push({ name: value.slice(0, colon).trim(), value: value.slice(colon + 1).trim() });
      continue;
    }
    if (token.startsWith("-X") && token.length > 2) {
      explicitMethod = token.slice(2).trim().toUpperCase();
      continue;
    }
    if (token.startsWith("-")) {
      if (token === "--compressed" || token === "-s" || token === "--silent" || token === "-v" || token === "--verbose") {
        continue;
      }
      if (token === "-o" || token === "--output" || token === "-A" || token === "--user-agent" || token === "-b" || token === "--cookie") {
        i += 1;
        continue;
      }
      continue;
    }
    if (request.url === "") request.url = token;
  }

  if (request.url === "") {
    throw new StoreError("No URL found in the curl command", "invalid");
  }
  request.url = request.url.replace(/^['"]|['"]$/g, "");
  request.headers = headers;
  if (dataParts.length > 0) request.data = dataParts.join("&");
  request.method = explicitMethod ?? (request.data !== undefined ? "POST" : "GET");
  if (explicitMethod === undefined && dataParts.some((d) => d.trimStart().startsWith("{"))) {
    request.method = "POST";
  }
  return request;
}

function urlPath(url: string): string {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
    try {
      const parsed = new URL(url);
      return parsed.pathname === "" ? "/" : parsed.pathname;
    } catch {
      return url;
    }
  }
  const withoutQuery = url.split("?")[0] ?? url;
  const withoutScheme = withoutQuery.replace(/^https?:\/\//i, "");
  return withoutScheme.split("/").slice(1).join("/") || "/";
}

function urlHost(url: string): string | undefined {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
    try {
      return new URL(url).hostname || undefined;
    } catch {
      return undefined;
    }
  }
  const host = url.replace(/^https?:\/\//i, "").split("/")[0];
  return host && host.includes(".") || host?.includes(":") ? host : undefined;
}

function titleFromRequest(request: CurlRequest): string {
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(request.url) ? "" : "//";
  if (scheme === "//") {
    const hostAndPath = request.url.split("?")[0] ?? request.url;
    return `${request.method} ${hostAndPath}`;
  }
  return `${request.method} ${urlPath(request.url)}`;
}

export function curlToSnippet(command: string, extraTags: string[] = []): NewSnippet {
  const request = parseCurl(command);
  const tags: string[] = [];
  for (const candidate of ["curl", "api", request.method.toLowerCase()]) {
    if (!tags.includes(candidate)) tags.push(candidate);
  }
  const host = urlHost(request.url);
  if (host !== undefined && !tags.includes(host)) tags.push(host);
  for (const tag of extraTags) {
    const clean = tag.trim().toLowerCase();
    if (clean && !tags.includes(clean)) tags.push(clean);
  }
  return {
    title: titleFromRequest(request),
    content: command.replace(/\r\n/g, "\n").trim(),
    tags,
    language: "bash",
  };
}

export function snippetToCurl(content: string): CurlRequest | undefined {
  const trimmed = content.trim();
  if (!/^curl\b/.test(trimmed)) return undefined;
  try {
    return parseCurl(trimmed);
  } catch {
    return undefined;
  }
}
