import { describe, expect, it } from "vitest";
import { parsePostmanCollection, postmanRequestToCurl } from "../src/core/postman.js";
import { parseCurl } from "../src/core/curl.js";
import { StoreError } from "../src/core/errors.js";

const collection = {
  info: { name: "API de vote" },
  item: [
    {
      name: "Authentification",
      item: [
        {
          name: "Connexion",
          request: {
            method: "POST",
            url: "https://api.example.com/login",
            header: [{ key: "Content-Type", value: "application/json" }],
            body: { mode: "raw", raw: '{"email":"a@b.c","password":"x"}' },
          },
        },
        {
          name: "Profil",
          request: {
            method: "GET",
            url: { raw: "https://api.example.com/me?full=1" },
            header: [{ key: "Authorization", value: "Bearer TOKEN" }, { key: "X-Debug", value: "1", disabled: true }],
          },
        },
      ],
    },
    {
      name: "Elections",
      item: [
        {
          name: "Vote",
          request: {
            method: "post",
            url: { protocol: "https", host: ["api", "example", "com"], path: ["api", "votes"] },
            body: { mode: "raw", raw: '{"candidat":3}' },
          },
        },
        { name: "Sans requete" },
      ],
    },
  ],
};

describe("postmanRequestToCurl", () => {
  it("builds a runnable curl with method, headers and body", () => {
    const curl = postmanRequestToCurl(collection.item[0]!.item[0]!.request!);
    expect(curl).toContain("curl -X POST https://api.example.com/login");
    expect(curl).toContain("-H 'Content-Type: application/json'");
    expect(curl).toContain(`--data-raw '{"email":"a@b.c","password":"x"}'`);
    const parsed = parseCurl(curl);
    expect(parsed.method).toBe("POST");
    expect(parsed.url).toBe("https://api.example.com/login");
    expect(parsed.data).toBe('{"email":"a@b.c","password":"x"}');
  });

  it("omits -X for GET and skips disabled headers", () => {
    const curl = postmanRequestToCurl(collection.item[0]!.item[1]!.request!);
    expect(curl.startsWith("curl '")).toBe(true);
    expect(curl).not.toContain("-X");
    expect(curl).toContain("Bearer TOKEN");
    expect(curl).not.toContain("X-Debug");
  });

  it("rebuilds a url from host and path parts", () => {
    const curl = postmanRequestToCurl(collection.item[1]!.item[0]!.request!);
    expect(curl).toContain("https://api.example.com/api/votes");
    expect(parseCurl(curl).method).toBe("POST");
  });

  it("refuses a request without url", () => {
    expect(() => postmanRequestToCurl({ method: "GET" })).toThrow(StoreError);
  });

  it("escapes single quotes in bodies", () => {
    const curl = postmanRequestToCurl({
      method: "POST",
      url: "https://a.test/x",
      body: { mode: "raw", raw: "l'apostrophe" },
    });
    expect(parseCurl(curl).data).toBe("l'apostrophe");
  });
});

describe("parsePostmanCollection", () => {
  it("flattens folders into titles and tags, and reports skipped items", () => {
    const result = parsePostmanCollection(JSON.stringify(collection));
    expect(result.snippets).toHaveLength(3);
    expect(result.skipped).toEqual(["Sans requete"]);

    const [connexion, profil, vote] = result.snippets;
    expect(connexion!.title).toBe("Authentification / Connexion");
    expect(connexion!.tags).toEqual(
      expect.arrayContaining(["postman", "api", "post", "authentification"]),
    );
    expect(profil!.title).toBe("Authentification / Profil");
    expect(profil!.tags).toContain("get");
    expect(vote!.title).toBe("Elections / Vote");
    expect(vote!.tags).toContain("elections");
    expect(result.snippets.every((s) => s.language === "bash")).toBe(true);
  });

  it("tolerates a BOM", () => {
    expect(parsePostmanCollection(`\uFEFF${JSON.stringify(collection)}`).snippets).toHaveLength(3);
  });

  it("rejects invalid JSON and wrong shapes", () => {
    expect(() => parsePostmanCollection("{pas du json")).toThrow(/Invalid Postman JSON/);
    expect(() => parsePostmanCollection("[]")).toThrow(StoreError);
    expect(() => parsePostmanCollection('{"info":{}}')).toThrow(/Collection v2.1/);
    expect(() => parsePostmanCollection('{"item":[]}')).toThrow(/no request/);
  });
});
