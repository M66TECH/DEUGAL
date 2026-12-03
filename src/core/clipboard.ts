import { spawnSync } from "node:child_process";
import { errorMessage, StoreError } from "./errors.js";

export interface ClipboardCommand {
  cmd: string;
  args: string[];
}

export interface ClipboardDeps {
  platform: NodeJS.Platform;
  which: (binary: string) => boolean;
  spawn: (cmd: string, args: string[], input: string) => { status: number | null; error?: Error };
}

export interface ClipboardPlan {
  command?: ClipboardCommand;
  error?: string;
}

const LINUX_CANDIDATES: ClipboardCommand[] = [
  { cmd: "wl-copy", args: [] },
  { cmd: "xclip", args: ["-selection", "clipboard"] },
  { cmd: "xsel", args: ["--clipboard", "--input"] },
];

export function planClipboard(platform: NodeJS.Platform, which: (binary: string) => boolean): ClipboardPlan {
  if (platform === "win32") return { command: { cmd: "clip", args: [] } };
  if (platform === "darwin") return { command: { cmd: "pbcopy", args: [] } };
  const found = LINUX_CANDIDATES.find((candidate) => which(candidate.cmd));
  if (!found) {
    return {
      error: "No clipboard tool found. Install wl-copy, xclip or xsel, or pipe the output instead.",
    };
  }
  return { command: found };
}

function defaultWhich(binary: string): boolean {
  const check = spawnSync("sh", ["-c", `command -v ${binary}`], { encoding: "utf8" });
  return check.status === 0;
}

function defaultSpawn(cmd: string, args: string[], input: string): { status: number | null; error?: Error } {
  const result = spawnSync(cmd, args, {
    input,
    encoding: "utf8",
  });
  if (result.error) return { status: null, error: result.error };
  return { status: result.status };
}

export function copyWith(text: string, deps: ClipboardDeps): void {
  const plan = planClipboard(deps.platform, deps.which);
  if (!plan.command) {
    throw new StoreError(plan.error ?? "Clipboard unavailable", "io");
  }
  const { cmd, args } = plan.command;
  let result: { status: number | null; error?: Error };
  try {
    result = deps.spawn(cmd, args, text);
  } catch (err) {
    throw new StoreError(`Failed to copy to clipboard: ${errorMessage(err)}`, "io");
  }
  if (result.error !== undefined) {
    throw new StoreError(`Failed to copy to clipboard: ${errorMessage(result.error)}`, "io");
  }
  if (result.status !== 0) {
    throw new StoreError(`Clipboard command "${cmd}" exited with code ${result.status}`, "io");
  }
}

export function copyToClipboard(text: string): void {
  copyWith(text, { platform: process.platform, which: defaultWhich, spawn: defaultSpawn });
}
