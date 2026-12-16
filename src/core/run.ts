import { spawnSync } from "node:child_process";
import { StoreError } from "./errors.js";

export type ShellChoice = string | true;

export interface RunOptions {
  platform?: NodeJS.Platform | undefined;
  shell?: string | undefined;
  cwd?: string | undefined;
  dryRun?: boolean | undefined;
}

export function resolveShell(platform: NodeJS.Platform = process.platform, forced?: string): ShellChoice {
  const value = forced?.trim();
  if (value !== undefined && value !== "") {
    if (value === "default" || value === "auto") return true;
    return value;
  }
  return platform === "win32" ? true : "/bin/sh";
}

export interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
  command: string;
}

export function runCommand(content: string, options: RunOptions = {}): RunResult {
  const command = content.trim();
  if (!command) {
    throw new StoreError("Cannot run an empty snippet", "invalid");
  }
  const shell = resolveShell(options.platform ?? process.platform, options.shell);
  if (options.dryRun === true) {
    const platform = options.platform ?? process.platform;
    let prefix: string;
    if (shell === true) prefix = platform === "win32" ? "cmd /c " : "sh -c ";
    else if (shell === "cmd.exe" || shell === "cmd") prefix = "cmd /c ";
    else prefix = `${shell} -c `;
    return { status: 0, stdout: "", stderr: "", command: `${prefix}${command}` };
  }
  const result = spawnSync(command, {
    cwd: options.cwd,
    encoding: "utf8",
    stdio: ["inherit", "pipe", "pipe"],
    shell,
  });
  if (result.error) {
    throw new StoreError(`Failed to start the shell: ${result.error.message}`, "io");
  }
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    command,
  };
}

const DANGEROUS_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\brm\s+(-[a-z]*\s+)*(\/|~|\$HOME)(\s|$)/i, reason: "supprime un dossier racine ou personnel" },
  { pattern: /\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r/i, reason: "suppression recursive forcee" },
  { pattern: /\bgit\s+push\s+[^\n]*(--force|-f)\b/i, reason: "force push" },
  { pattern: /\bgit\s+reset\s+--hard\b/i, reason: "perte des modifications locales" },
  { pattern: /\bgit\s+clean\s+-[a-z]*[dfx]/i, reason: "suppression de fichiers non suivis" },
  { pattern: /\bDROP\s+(TABLE|DATABASE)\b/i, reason: "destruction de donnees SQL" },
  { pattern: /\bTRUNCATE\s+TABLE\b/i, reason: "destruction de donnees SQL" },
  { pattern: /\bmkfs(\.\w+)?\b/i, reason: "formatage de disque" },
  { pattern: /\bdd\s+[^\n]*of=\/dev\//i, reason: "ecriture brute sur un peripherique" },
  { pattern: /:\(\)\s*\{[^}]*\}\s*;\s*:/, reason: "fork bomb" },
  { pattern: /\bshutdown\b|\breboot\b/i, reason: "arret de la machine" },
  { pattern: /\bsudo\s+rm\b/i, reason: "suppression avec privileges eleves" },
];

export function assessRisk(content: string): string[] {
  const reasons: string[] = [];
  for (const { pattern, reason } of DANGEROUS_PATTERNS) {
    if (pattern.test(content) && !reasons.includes(reason)) reasons.push(reason);
  }
  return reasons;
}

export function isRisky(content: string): boolean {
  return assessRisk(content).length > 0;
}

export function shellLabel(platform: NodeJS.Platform = process.platform, forced?: string): string {
  const shell = resolveShell(platform, forced);
  if (shell === true) return platform === "win32" ? "cmd.exe" : "/bin/sh";
  return shell;
}
