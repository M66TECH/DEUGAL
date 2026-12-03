import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { errorMessage, StoreError } from "./errors.js";

export interface EditorDeps {
  editor: string;
  createTempDir: () => string;
  runEditor: (editor: string, file: string) => { status: number | null; error?: Error };
}

export function defaultEditor(env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env.EDITOR?.trim() || env.VISUAL?.trim();
  if (fromEnv) return fromEnv;
  return process.platform === "win32" ? "notepad" : "vi";
}

export function editSnippet(initial: string, deps: EditorDeps): string {
  const { editor, createTempDir, runEditor } = deps;
  let dir: string | undefined;
  try {
    dir = createTempDir();
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, "snippet.md");
    writeFileSync(file, initial, "utf8");
    const result = runEditor(editor, file);
    if (result.error !== undefined) {
      throw new StoreError(
        `Failed to start editor "${editor}": ${errorMessage(result.error)}. Set EDITOR to a command in your PATH.`,
        "io",
      );
    }
    if (result.status !== 0) {
      throw new StoreError(`Editor "${editor}" exited with code ${result.status}`, "io");
    }
    return readFileSync(file, "utf8");
  } catch (err) {
    if (err instanceof StoreError) throw err;
    throw new StoreError(`Editor failed: ${errorMessage(err)}`, "io");
  } finally {
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  }
}

function defaultCreateTempDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), "deugal-edit-"));
}

function defaultRunEditor(editor: string, file: string): { status: number | null; error?: Error } {
  const result = spawnSync(editor, [file], { stdio: "inherit", shell: process.platform === "win32" });
  if (result.error) return { status: null, error: result.error };
  return { status: result.status };
}

export function editInEditor(initial: string, editor?: string): string {
  return editSnippet(initial, {
    editor: editor?.trim() || defaultEditor(),
    createTempDir: defaultCreateTempDir,
    runEditor: defaultRunEditor,
  });
}
