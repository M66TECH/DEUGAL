import { describe, expect, it } from "vitest";
import {
  curlRequestToItem,
  serializePostmanCollection,
  snippetToPostmanItem,
  snippetsToPostmanCollection,
} from "../src/core/postman-export.js";
import { parsePostmanCollection, postmanRequestToCurl } from "../src/core/postman.js";
import { parseCurl } from "../src/core/curl.js";
import type { Snippet } from "../src/core/types.js";

function snippet(overrides: Partial<Snippet> & { title: string; content: string }): Snippet {
  const now = "2026-06-01T00:00:00.000Z";
  return { id: "abcd1234", tags: [], createdAt: now, updatedAt: now, useCount: 0, ...overrides };
}

const login = snippet({
  title: "Auth / Login",
  content: `curl -X POST 'https://api.example.com/login' -H 'Content-Type: application/json' --data-raw '{"email":"a@b.c"}'`,
  tags: ["curl", "api", "post", "auth"],
  language: "bash",
});

const profile = snippet({
  id: "ef567890",
  title: "Auth / Profil",
  content: "curl 'https://api.example.com/me?full=1' -H 'Authorization: Bearer TOKEN'",
  tags: ["curl", "api", "get", "auth"],
  language: "bash",
});

const vote = snippet({
  id: "gh901234",
  title: "Elections / Vote",
  content: `curl -X POST https://api.example.com/api/votes --data-raw '{"candidat":3}'`,
  tags: ["curl", "api", "post", "elections"],
  language: "bash",
});

const notCurl = snippet({
  id: "zz000000",
  title: "git status",
  content: "git status",
  tags: ["git"],
});

describe("curlRequestToItem", () => {
  it("keeps method, url parts, headers and a json body", () => {
    const request = parseCurl(login.content);
    const item = curlRequestToItem("Connexion", request);
    expect(item.name).toBe("Connexion");
    expect(item.request.method).toBe("POST");
    expect(item.request.url.raw).toBe("https://api.example.com/login");
    expect(item.request.url.protocol).toBe("https");
    expect(item.request.url.host).toEqual(["api", "example", "com"]);
    expect(item.request.url.path).toEqual(["login"]);
    expect(item.request.header).toEqual([{ key: "Content-Type", value: "application/json" }]);
    expect(item.request.body?.mode).toBe("raw");
    expect(item.request.body?.raw).toBe('{"email":"a@b.c"}');
    expect(item.request.body?.options?.raw.language).toBe("json");
  });

  it("splits query parameters", () => {
    const item = curlRequestToItem("Profil", parseCurl(profile.content));
    expect(item.request.url.query).toEqual([{ key: "full", value: "1" }]);
  });

  it("labels plain text bodies", () => {
    const item = curlRequestToItem("x", parseCurl(`curl https://a.test -d 'a=1'`));
    expect(item.request.body?.options?.raw.language).toBe("text");
  });
});

describe("snippetToPostmanItem", () => {
  it("refuses content that is not curl", () => {
    expect(() => snippetToPostmanItem(notCurl)).toThrow();
  });
});

describe("snippetsToPostmanCollection", () => {
  it("groups requests by first meaningful tag and reports skipped snippets", () => {
    const { collection, skipped, requestCount } = snippetsToPostmanCollection([login, profile, vote, notCurl]);
    expect(requestCount).toBe(3);
    expect(skipped).toEqual([notCurl]);
    const folders = collection.item as Array<{ name: string; item: unknown[] }>;
    expect(folders.map((f) => f.name).sort()).toEqual(["auth", "elections"]);
    const auth = folders.find((f) => f.name === "auth")!;
    expect(auth.item).toHaveLength(2);
    expect(collection.info.schema).toContain("v2.1.0");
    expect(collection.info.name).toBe("deugal snippets");
  });

  it("supports a flat export and a custom name", () => {
    const { collection, requestCount } = snippetsToPostmanCollection([login, vote], {
      groupByTag: false,
      name: "API de vote",
    });
    expect(requestCount).toBe(2);
    expect(collection.info.name).toBe("API de vote");
    expect(collection.item.every((entry) => "request" in entry)).toBe(true);
  });

  it("returns an empty collection for non curl snippets only", () => {
    const result = snippetsToPostmanCollection([notCurl]);
    expect(result.collection.item).toEqual([]);
    expect(result.skipped).toHaveLength(1);
  });
});

describe("round trip deugal vers postman vers deugal", () => {
  it("preserves method, url, headers and body", () => {
    const { collection } = snippetsToPostmanCollection([login, profile, vote]);
    const text = serializePostmanCollection(collection);
    const back = parsePostmanCollection(text);
    expect(back.snippets).toHaveLength(3);

    const byTitle = new Map(back.snippets.map((s) => [s.title.split(" / ").pop(), s]));
    const reLogin = parseCurl(byTitle.get("Login")!.content);
    expect(reLogin.method).toBe("POST");
    expect(reLogin.url).toBe("https://api.example.com/login");
    expect(reLogin.data).toBe('{"email":"a@b.c"}');
    expect(reLogin.headers).toEqual([{ name: "Content-Type", value: "application/json" }]);

    const reProfil = parseCurl(byTitle.get("Profil")!.content);
    expect(reProfil.method).toBe("GET");
    expect(reProfil.url).toBe("https://api.example.com/me?full=1");
    expect(reProfil.headers[0]?.name).toBe("Authorization");
  });

  it("every exported request converts back to the same curl", () => {
    const { collection } = snippetsToPostmanCollection([login, profile, vote], { groupByTag: false });
    for (const entry of collection.item) {
      const request = (entry as { request: Parameters<typeof postmanRequestToCurl>[0] }).request;
      const curl = postmanRequestToCurl(request);
      expect(curl.startsWith("curl")).toBe(true);
      expect(() => parseCurl(curl)).not.toThrow();
    }
  });
});
