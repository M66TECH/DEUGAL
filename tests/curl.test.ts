import { describe, expect, it } from "vitest";
import { curlToSnippet, parseCurl, snippetToCurl } from "../src/core/curl.js";
import { StoreError } from "../src/core/errors.js";

describe("tokenize via parseCurl", () => {
  it("handles single quotes, double quotes and escaped spaces", () => {
    const request = parseCurl(`curl 'https://api.test/users?page=1' -H 'Accept: application/json'`);
    expect(request.url).toBe("https://api.test/users?page=1");
    expect(request.headers).toEqual([{ name: "Accept", value: "application/json" }]);
  });

  it("supports line continuations copied from a shell", () => {
    const command = `curl -X POST 'https://api.test/login' \\
  -H 'Content-Type: application/json' \\
  -d '{"email":"a@b.c"}'`;
    const request = parseCurl(command);
    expect(request.method).toBe("POST");
    expect(request.url).toBe("https://api.test/login");
    expect(request.data).toBe('{"email":"a@b.c"}');
  });

  it("rejects unclosed quotes", () => {
    expect(() => parseCurl(`curl 'https://a.test`)).toThrow(/quote is not closed/);
  });

  it("rejects non curl commands", () => {
    expect(() => parseCurl("wget https://a.test")).toThrow(StoreError);
    expect(() => parseCurl("")).toThrow(StoreError);
  });
});

describe("parseCurl", () => {
  it("defaults to GET", () => {
    const request = parseCurl("curl https://api.test/health");
    expect(request.method).toBe("GET");
    expect(request.data).toBeUndefined();
  });

  it("defaults to POST when data is present", () => {
    expect(parseCurl(`curl https://api.test/votes -d 'id=42'`).method).toBe("POST");
  });

  it("respects explicit methods", () => {
    expect(parseCurl("curl -X DELETE https://api.test/votes/42").method).toBe("DELETE");
    expect(parseCurl("curl -XPUT https://api.test/x").method).toBe("PUT");
    expect(parseCurl("curl --request PATCH https://api.test/x").method).toBe("PATCH");
  });

  it("collects multiple data parts", () => {
    const request = parseCurl("curl https://a.test -d 'a=1' -d 'b=2'");
    expect(request.data).toBe("a=1&b=2");
  });

  it("converts basic auth to an Authorization header", () => {
    const request = parseCurl("curl -u user:pass https://a.test");
    expect(request.headers[0]?.name).toBe("Authorization");
    expect(request.headers[0]?.value).toBe(`Basic ${Buffer.from("user:pass").toString("base64")}`);
  });

  it("ignores harmless flags and their values", () => {
    const request = parseCurl(`curl -s --compressed -A 'Mozilla/5.0' -o out.json https://a.test/data`);
    expect(request.url).toBe("https://a.test/data");
    expect(request.method).toBe("GET");
  });

  it("prefers --url and falls back to the first bare token", () => {
    expect(parseCurl("curl --url https://a.test/one https://a.test/two").url).toBe("https://a.test/one");
    expect(parseCurl("curl https://a.test/first -H 'X: y'").url).toBe("https://a.test/first");
  });

  it("rejects a command without a URL", () => {
    expect(() => parseCurl("curl -X GET -H 'A: b'")).toThrow(/No URL/);
  });

  it("rejects flags missing their value", () => {
    expect(() => parseCurl("curl -H")).toThrow(/Missing value/);
    expect(() => parseCurl("curl -X")).toThrow(/Missing value/);
  });
});

describe("curlToSnippet", () => {
  it("builds a readable title, bash content and api tags", () => {
    const snippet = curlToSnippet(`curl -X POST 'https://api.example.com/api/votes' -d '{"id":1}'`);
    expect(snippet.title).toBe("POST /api/votes");
    expect(snippet.language).toBe("bash");
    expect(snippet.tags).toContain("curl");
    expect(snippet.tags).toContain("api");
    expect(snippet.tags).toContain("post");
    expect(snippet.tags).toContain("api.example.com");
    expect(snippet.content.startsWith("curl -X POST")).toBe(true);
  });

  it("adds caller tags without duplicates", () => {
    const snippet = curlToSnippet("curl https://api.x.test/a", ["API", "projet", "curl"]);
    expect(snippet.tags.filter((t) => t === "api")).toHaveLength(1);
    expect(snippet.tags).toContain("projet");
  });

  it("handles urls without scheme", () => {
    const snippet = curlToSnippet("curl -X GET localhost:8000/api/health");
    expect(snippet.title).toBe("GET localhost:8000/api/health");
    expect(snippet.content).toContain("localhost:8000");
  });
});

describe("snippetToCurl", () => {
  it("parses stored curl snippets", () => {
    const request = snippetToCurl("curl -X POST https://a.test/x -d 'k=v'");
    expect(request?.method).toBe("POST");
  });

  it("returns undefined for content that is not a curl command", () => {
    expect(snippetToCurl("git status")).toBeUndefined();
    expect(snippetToCurl("curl 'unclosed")).toBeUndefined();
  });
});
