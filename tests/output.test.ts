import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fmtDate,
  printError,
  printInfoLine,
  printList,
  printShow,
  printSuccess,
  printTags,
  truncate,
} from "../src/ui/output.js";
import { setColorEnabled } from "../src/ui/color.js";
import type { Snippet } from "../src/core/types.js";

function snippet(overrides: Partial<Snippet> & { title: string }): Snippet {
  const now = "2026-05-04T10:20:30.000Z";
  return { id: "abcd1234", content: "echo hello", tags: [], createdAt: now, updatedAt: now, useCount: 0, ...overrides };
}

function captureAll(run: () => void): { out: string; err: string } {
  const out: string[] = [];
  const err: string[] = [];
  const outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
    out.push(String(chunk));
    return true;
  });
  const errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
    err.push(String(chunk));
    return true;
  });
  try {
    run();
  } finally {
    outSpy.mockRestore();
    errSpy.mockRestore();
  }
  return { out: out.join(""), err: err.join("") };
}

afterEach(() => {
  setColorEnabled(false);
});

describe("truncate", () => {
  it("keeps short text untouched", () => {
    expect(truncate("court", 10)).toBe("court");
  });

  it("adds an ellipsis when too long", () => {
    expect(truncate("abcdefghij", 7)).toBe("abcd...");
  });

  it("hard cuts when there is no room for the ellipsis", () => {
    expect(truncate("abcdefghij", 3)).toBe("abc");
    expect(truncate("abcdefghij", 1)).toBe("a");
  });
});

describe("fmtDate", () => {
  it("keeps the date part of a valid ISO string", () => {
    expect(fmtDate("2026-05-04T10:20:30.000Z")).toBe("2026-05-04");
  });

  it("returns a placeholder for missing or invalid dates", () => {
    expect(fmtDate(undefined)).toBe("?");
    expect(fmtDate("")).toBe("?");
    expect(fmtDate("pas une date")).toBe("?");
  });
});

describe("printTags", () => {
  it("prints each tag with its count", () => {
    const { out } = captureAll(() => printTags([{ tag: "git", count: 3 }, { tag: "sql", count: 1 }]));
    expect(out).toContain("git");
    expect(out).toContain("3");
    expect(out.split("\n").filter(Boolean)).toHaveLength(2);
  });
});

describe("printInfoLine et printSuccess", () => {
  it("write to stdout", () => {
    const info = captureAll(() => printInfoLine("info"));
    expect(info.out).toContain("info");
    const success = captureAll(() => printSuccess("fait"));
    expect(success.out).toContain("fait");
  });
});

describe("printError", () => {
  it("writes to stderr with a prefix", () => {
    const { out, err } = captureAll(() => printError("boum"));
    expect(err).toContain("boum");
    expect(out).toBe("");
  });
});

describe("printList", () => {
  it("shows the header, each snippet and the pinned marker", () => {
    const { out } = captureAll(() =>
      printList(
        [
          snippet({ title: "epingle", pinned: true, tags: ["git"] }),
          snippet({ id: "ef567890", title: "simple", useCount: 2, language: "bash" }),
        ],
        "recent" as never,
      ),
    );
    const lines = out.split("\n").filter(Boolean);
    expect(lines[0]).toContain("id");
    expect(lines[0]).toContain("title");
    expect(out).toContain("* epingle");
    expect(out).toContain("git");
    expect(out).toContain("bash");
    expect(out).toContain("2");
  });

  it("truncates very long titles and tag lists", () => {
    const { out } = captureAll(() =>
      printList([snippet({ title: "t".repeat(80), tags: ["a".repeat(40)] })], "recent" as never),
    );
    expect(out).toContain("...");
  });
});

describe("printShow", () => {
  it("prints metadata, the separator and raw content", () => {
    const { out } = captureAll(() =>
      printShow(
        snippet({
          title: "ma commande",
          tags: ["git", "urgence"],
          language: "bash",
          description: "une description",
          useCount: 4,
        }),
      ),
    );
    expect(out).toContain("id");
    expect(out).toContain("abcd1234");
    expect(out).toContain("ma commande");
    expect(out).toContain("git, urgence");
    expect(out).toContain("2026-05-04");
    expect(out).toContain("une description");
    expect(out).toContain("echo hello");
  });

  it("omits the description row when absent", () => {
    const { out } = captureAll(() => printShow(snippet({ title: "sans texte long" })));
    expect(out).not.toContain("desc");
  });
});
