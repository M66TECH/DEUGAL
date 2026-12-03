import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { copyWith, planClipboard } from "../src/core/clipboard.js";
import { editSnippet } from "../src/core/editor.js";
import { StoreError } from "../src/core/errors.js";

describe("planClipboard", () => {
  it("uses clip on Windows and pbcopy on macOS", () => {
    expect(planClipboard("win32", () => false).command).toEqual({ cmd: "clip", args: [] });
    expect(planClipboard("darwin", () => false).command).toEqual({ cmd: "pbcopy", args: [] });
  });

  it("prefers wl-copy then xclip then xsel on Linux", () => {
    expect(planClipboard("linux", (bin) => bin === "wl-copy").command?.cmd).toBe("wl-copy");
    expect(planClipboard("linux", (bin) => bin === "xclip").command?.cmd).toBe("xclip");
    expect(planClipboard("linux", (bin) => bin === "xsel").command?.cmd).toBe("xsel");
    expect(planClipboard("linux", (bin) => bin === "xclip").command?.args).toEqual(["-selection", "clipboard"]);
  });

  it("explains what to install when nothing is found on Linux", () => {
    const plan = planClipboard("linux", () => false);
    expect(plan.command).toBeUndefined();
    expect(plan.error).toContain("wl-copy");
    expect(plan.error).toContain("xclip");
  });
});

describe("copyWith", () => {
  const base = { which: () => true };

  it("passes the text to the chosen command", () => {
    const calls: Array<{ cmd: string; input: string }> = [];
    copyWith("hello", {
      ...base,
      platform: "win32",
      spawn: (cmd, _args, input) => {
        calls.push({ cmd, input });
        return { status: 0 };
      },
    });
    expect(calls).toEqual([{ cmd: "clip", input: "hello" }]);
  });

  it("raises a clear error when the tool is missing", () => {
    expect(() =>
      copyWith("x", { platform: "linux", which: () => false, spawn: () => ({ status: 0 }) }),
    ).toThrow(/No clipboard tool found/);
  });

  it("reports a non-zero exit code", () => {
    expect(() =>
      copyWith("x", { platform: "darwin", which: () => true, spawn: () => ({ status: 3 }) }),
    ).toThrow(/exited with code 3/);
  });

  it("wraps spawn errors and thrown exceptions", () => {
    const spawnError = new StoreError("boom", "io");
    expect(() =>
      copyWith("x", { platform: "win32", which: () => true, spawn: () => ({ status: null, error: spawnError }) }),
    ).toThrow(/Failed to copy to clipboard: boom/);
    expect(() =>
      copyWith("x", {
        platform: "win32",
        which: () => true,
        spawn: () => {
          throw new Error("crash");
        },
      }),
    ).toThrow(/Failed to copy to clipboard: crash/);
  });
});

describe("editSnippet", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), "deugal-editor-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("returns the edited content and passes the initial text", () => {
    const result = editSnippet("initial", {
      editor: "fake",
      createTempDir: () => path.join(dir, "tmp"),
      runEditor: (editor, file) => {
        expect(editor).toBe("fake");
        expect(existsSync(file)).toBe(true);
        writeFileSync(file, "modifie\n", "utf8");
        return { status: 0 };
      },
    });
    expect(result).toBe("modifie\n");
  });

  it("fails clearly when the editor cannot start", () => {
    expect(() =>
      editSnippet("x", {
        editor: "absent",
        createTempDir: () => path.join(dir, "tmp2"),
        runEditor: () => ({ status: null, error: new Error("ENOENT") }),
      }),
    ).toThrow(/Failed to start editor "absent"/);
  });

  it("fails when the editor exits with a non-zero status", () => {
    expect(() =>
      editSnippet("x", {
        editor: "vim",
        createTempDir: () => path.join(dir, "tmp3"),
        runEditor: () => ({ status: 2 }),
      }),
    ).toThrow(/exited with code 2/);
  });

  it("cleans up its temporary directory", () => {
    const tempDir = path.join(dir, "cleanup");
    editSnippet("x", {
      editor: "fake",
      createTempDir: () => tempDir,
      runEditor: (_editor, file) => {
        writeFileSync(file, "y", "utf8");
        return { status: 0 };
      },
    });
    expect(existsSync(tempDir)).toBe(false);
  });
});
