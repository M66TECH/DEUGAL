import { describe, expect, it } from "vitest";
import { assessRisk, isRisky, resolveShell, runCommand, shellLabel } from "../src/core/run.js";
import { StoreError } from "../src/core/errors.js";

describe("resolveShell", () => {
  it("uses the platform default shell", () => {
    expect(resolveShell("win32")).toBe(true);
    expect(resolveShell("linux")).toBe("/bin/sh");
    expect(resolveShell("darwin")).toBe("/bin/sh");
  });

  it("honours an explicit shell", () => {
    expect(resolveShell("linux", "bash")).toBe("bash");
    expect(resolveShell("win32", "powershell.exe")).toBe("powershell.exe");
    expect(resolveShell("win32", "default")).toBe(true);
    expect(resolveShell("win32", "   ")).toBe(true);
  });

  it("labels the shell for display", () => {
    expect(shellLabel("win32")).toBe("cmd.exe");
    expect(shellLabel("linux")).toBe("/bin/sh");
    expect(shellLabel("linux", "zsh")).toBe("zsh");
  });
});

describe("runCommand", () => {
  it("executes a command and captures stdout", () => {
    const result = runCommand(`node -e "console.log('bonjour')"`);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("bonjour");
  });

  it("propagates the exit code", () => {
    expect(runCommand(`node -e "process.exit(3)"`).status).toBe(3);
  });

  it("captures stderr", () => {
    expect(runCommand(`node -e "console.error('oups')"`).stderr).toContain("oups");
  });

  it("runs mitiples commands separated by operators", () => {
    const result = runCommand(`node -e "console.log('a')" && node -e "console.log('b')"`);
    expect(result.stdout).toContain("a");
    expect(result.stdout).toContain("b");
  });

  it("does not execute anything in dry-run mode", () => {
    const result = runCommand("echo ne-pas-executer", { dryRun: true });
    expect(result.stdout).toBe("");
    expect(result.status).toBe(0);
    expect(result.command).toContain("ne-pas-executer");
  });

  it("refuses empty content", () => {
    expect(() => runCommand("   ")).toThrow(StoreError);
  });
});

describe("assessRisk", () => {
  it("flags destructive commands", () => {
    expect(isRisky("rm -rf /")).toBe(true);
    expect(isRisky("rm -rf ~")).toBe(true);
    expect(isRisky("git push --force origin main")).toBe(true);
    expect(isRisky("git push -f origin master")).toBe(true);
    expect(isRisky("git reset --hard HEAD~1")).toBe(true);
    expect(isRisky("git clean -fdx")).toBe(true);
    expect(isRisky("DROP TABLE users;")).toBe(true);
    expect(isRisky("TRUNCATE TABLE votes")).toBe(true);
    expect(isRisky("sudo rm /etc/hosts")).toBe(true);
    expect(isRisky("mkfs.ext4 /dev/sda1")).toBe(true);
    expect(isRisky("dd if=/dev/zero of=/dev/sda")).toBe(true);
  });

  it("explains each risk in French", () => {
    const reasons = assessRisk("git push -f origin master");
    expect(reasons.join(" ")).toContain("force push");
    expect(reasons.length).toBe(1);
  });

  it("accepts ordinary commands", () => {
    expect(isRisky("git status")).toBe(false);
    expect(isRisky("git push origin master")).toBe(false);
    expect(isRisky("docker ps -a")).toBe(false);
    expect(isRisky("npm test")).toBe(false);
    expect(isRisky("rm fichier.txt")).toBe(false);
    expect(isRisky("cat /etc/hosts")).toBe(false);
    expect(isRisky("curl https://api.test/health")).toBe(false);
  });

  it("does not double count identical reasons", () => {
    const reasons = assessRisk("git reset --hard && git reset --hard");
    expect(reasons).toHaveLength(1);
  });
});
