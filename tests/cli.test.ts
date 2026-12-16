import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { main, parseTags } from "../src/cli.js";
import { SnippetStore } from "../src/core/store.js";
import { sync } from "../src/core/sync.js";

let homeDir: string;
let storeFile: string;
const savedEnv = { ...process.env };

beforeEach(() => {
  homeDir = mkdtempSync(path.join(os.tmpdir(), "deugal-cli-"));
  storeFile = path.join(homeDir, "snippets.json");
  process.env.DEUGAL_HOME = homeDir;
});

afterEach(() => {
  rmSync(homeDir, { recursive: true, force: true });
  for (const key of Object.keys(process.env)) {
    if (key in savedEnv) process.env[key] = savedEnv[key];
    else delete process.env[key];
  }
});

function store(): SnippetStore {
  return new SnippetStore(storeFile);
}

function idByTitle(title: string): string {
  const found = store().all().find((s) => s.title === title);
  if (!found) throw new Error(`test setup error: no snippet titled "${title}"`);
  return found.id;
}

async function capture(run: () => Promise<number>): Promise<{ code: number; out: string; err: string }> {
  const chunks: string[] = [];
  const errors: string[] = [];
  const originalOut = process.stdout.write.bind(process.stdout);
  const originalErr = process.stderr.write.bind(process.stderr);
  const patchedOut = ((chunk: unknown): boolean => {
    chunks.push(typeof chunk === "string" ? chunk : String(chunk));
    return true;
  }) as typeof process.stdout.write;
  const patchedErr = ((chunk: unknown): boolean => {
    errors.push(typeof chunk === "string" ? chunk : String(chunk));
    return true;
  }) as typeof process.stderr.write;
  process.stdout.write = patchedOut;
  process.stderr.write = patchedErr;
  try {
    const code = await run();
    return { code, out: chunks.join(""), err: errors.join("") };
  } finally {
    process.stdout.write = originalOut;
    process.stderr.write = originalErr;
  }
}

describe("parseTags", () => {
  it("splits commas, trims, lowercases, dedupes", () => {
    expect(parseTags(["Git,hooks", "  git ", "TS", ""])).toEqual(["git", "hooks", "ts"]);
    expect(parseTags(undefined)).toEqual([]);
  });
});

describe("validation des arguments", () => {
  it("rejects non numeric limits instead of silently showing nothing", async () => {
    await capture(() => main(["add", "un", "1"]));
    const { err } = await capture(() => main(["list", "--limit", "abc"]));
    expect(err).toContain("Invalid limit");
    expect(await main(["list", "--limit", "abc"])).toBe(1);
    expect(await main(["history", "-n", "abc"])).toBe(1);
    expect(await main(["recent", "abc"])).toBe(1);
    expect(await main(["recover", "--from", "abc"])).toBe(1);
  });

  it("accepts numeric limits", async () => {
    await capture(() => main(["add", "un", "1"]));
    await capture(() => main(["add", "deux", "2"]));
    const { code, out } = await capture(() => main(["list", "--limit", "1"]));
    expect(code).toBe(0);
    expect(out).toContain("1 snippet(s)");
  });

  it("names the empty title when the title is blank", async () => {
    const { err } = await capture(() => main(["add", "", "du contenu"]));
    expect(err).toContain("title cannot be empty");
    expect(err).not.toContain("content is empty");
  });

  it("reports a missing import file clearly", async () => {
    const missing = path.join(homeDir, "absent.json");
    const { code, err } = await capture(() => main(["import", missing]));
    expect(code).toBe(1);
    expect(err).toContain("File not found");
    expect(err).not.toContain("ENOENT");
    expect(await main(["import-lines", missing])).toBe(1);
  });

  it("reports a missing migrate file clearly", async () => {
    const missing = path.join(homeDir, "absent-store.json");
    const { err } = await capture(() => main(["migrate", missing]));
    expect(err).toContain("No store file");
  });
});

describe("main() CLI flows", () => {
  it("shows version and exits 0", async () => {
    const { code, out } = await capture(() => main(["--version"]));
    expect(code).toBe(0);
    expect(out.trim()).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("add creates a snippet in the configured store", async () => {
    const { code } = await capture(() =>
      main(["add", "my snippet", "the content", "-t", "git", "-l", "bash"]),
    );
    expect(code).toBe(0);
    expect(existsSync(storeFile)).toBe(true);
    const snippet = store().all()[0]!;
    expect(snippet.title).toBe("my snippet");
    expect(snippet.content).toBe("the content");
    expect(snippet.tags).toEqual(["git"]);
    expect(snippet.language).toBe("bash");
  });

  it("add fails cleanly when content is missing", async () => {
    const code = await main(["add", "only a title"]);
    expect(code).toBe(1);
  });

  it("add --json prints the created snippet", async () => {
    const { code, out } = await capture(() => main(["add", "json", "pretty", "--json"]));
    expect(code).toBe(0);
    const printed = JSON.parse(out) as { title: string; content: string };
    expect(printed.title).toBe("json");
    expect(printed.content).toBe("pretty");
  });

  it("unknown commands exit 1", async () => {
    const code = await main(["frobnicate"]);
    expect(code).toBe(1);
  });

  it("list prints a table and list --tag filters", async () => {
    await capture(() => main(["add", "one", "1", "-t", "alpha"]));
    await capture(() => main(["add", "two", "2", "-t", "beta"]));
    const { code, out } = await capture(() => main(["list", "--tag", "beta"]));
    expect(code).toBe(0);
    expect(out).toContain("two");
    expect(out).not.toContain(" one ");
    expect(out).toContain("1 snippet(s)");
  });

  it("list --json prints the whole collection", async () => {
    await capture(() => main(["add", "one", "content-uno"]));
    const { code, out } = await capture(() => main(["list", "--json"]));
    expect(code).toBe(0);
    const parsed = JSON.parse(out) as Array<{ title: string }>;
    expect(parsed).toHaveLength(1);
    expect(parsed[0]!.title).toBe("one");
  });

  it("show resolves by prefix and errors for unknown ids", async () => {
    await capture(() => main(["add", "target", "body"]));
    const id = store().all()[0]!.id;
    const { code, out } = await capture(() => main(["show", id.slice(0, 3)]));
    expect(code).toBe(0);
    expect(out).toContain("target");
    expect(out).toContain("body");
    expect(await main(["show", "zzzzzzzz"])).toBe(1);
  });

  it("use --no-track prints without bumping counter", async () => {
    await capture(() => main(["add", "piped", "hello world"]));
    const id = store().all()[0]!.id;
    const { out } = await capture(() => main(["use", id, "--no-track"]));
    expect(out).toBe("hello world\n");
    expect(store().all()[0]!.useCount).toBe(0);
    await capture(() => main(["use", id]));
    expect(store().all()[0]!.useCount).toBe(1);
  });

  it("tag rename renames a tag on every snippet", async () => {
    await capture(() => main(["add", "one", "1", "-t", "kubernets"]));
    await capture(() => main(["add", "two", "2", "-t", "kubernets", "ops"]));
    expect(await main(["tag", "rename", "kubernets", "k8s"])).toBe(0);
    const all = store().all();
    expect(all.find((s) => s.title === "one")?.tags).toEqual(["k8s"]);
    expect(all.find((s) => s.title === "two")?.tags).toEqual(["k8s", "ops"]);
    expect(await main(["tag", "rename", "nothing", "x"])).toBe(0);
  });

  it("candidates lists command names and matching ids", async () => {
    await capture(() => main(["add", "list files", "ls -la"]));
    const id = idByTitle("list files");
    const { out: empty } = await capture(() => main(["candidates"]));
    expect(empty).toContain("search");
    const { out: partial } = await capture(() => main(["candidates", id.slice(0, 3)]));
    expect(partial).toContain("list files");
    const { out: title } = await capture(() => main(["candidates", "list fi"]));
    expect(title).toContain(id);
  });

  it("completions prints a script per shell and rejects the rest", async () => {
    const bash = await capture(() => main(["completions", "bash"]));
    expect(bash.code).toBe(0);
    expect(bash.out).toContain("complete -F _deugal_complete deugal");
    const ps = await capture(() => main(["completions", "powershell"]));
    expect(ps.out).toContain("Register-ArgumentCompleter");
    const zsh = await capture(() => main(["completions", "zsh"]));
    expect(zsh.out).toContain("#compdef deugal");
    expect(await main(["completions", "fish"])).toBe(1);
  });

  it("NO_COLOR disables colours in command output", async () => {
    await capture(() => main(["add", "couleur", "x"]));
    const previousNoColor = process.env.NO_COLOR;
    const previousForce = process.env.FORCE_COLOR;
    process.env.NO_COLOR = "1";
    delete process.env.FORCE_COLOR;
    try {
      const { out } = await capture(() => main(["list"]));
      expect(out).not.toContain("\x1b[");
      expect(out).toContain("couleur");
    } finally {
      if (previousNoColor === undefined) delete process.env.NO_COLOR;
      else process.env.NO_COLOR = previousNoColor;
      if (previousForce !== undefined) process.env.FORCE_COLOR = previousForce;
    }
  });

  it("config color never removes ANSI codes from output", async () => {
    const { out: before } = await capture(() => main(["add", "colorful", "snippet", "--json"]));
    expect(before).not.toContain("\x1b[");
    expect(await main(["config", "set", "color", "never"])).toBe(0);
    const { out: after } = await capture(() => main(["list"]));
    expect(after).not.toContain("\x1b[");
    expect(await main(["config", "set", "color", "always"])).toBe(0);
    const { out: forced } = await capture(() => main(["list"]));
    expect(forced).toContain("\x1b[");
    expect(await main(["config", "reset"])).toBe(0);
  });

  it("config set, get and reset persist preferences", async () => {
    expect(await main(["config", "set", "sort", "alpha"])).toBe(0);
    expect(await main(["config", "set", "limit", "7"])).toBe(0);
    expect(await main(["config", "set", "editor", "notepad"])).toBe(0);
    const { code, out } = await capture(() => main(["config"]));
    expect(code).toBe(0);
    expect(out).toContain("sort:    alpha");
    expect(out).toContain("limit:   7");
    expect(out).toContain("editor:  notepad");
    expect(await main(["config", "set", "nope", "1"])).toBe(1);
    expect(await main(["config", "set", "limit", "zero"])).toBe(1);
    expect(await main(["config", "reset"])).toBe(0);
    const { out: after } = await capture(() => main(["config"]));
    expect(after).toContain("(default: recent)");
  });

  it("list applies the configured sort and limit", async () => {
    await capture(() => main(["add", "aaa", "1"]));
    await capture(() => main(["add", "bbb", "2"]));
    await capture(() => main(["add", "ccc", "3"]));
    expect(await main(["config", "set", "sort", "alpha"])).toBe(0);
    expect(await main(["config", "set", "limit", "2"])).toBe(0);
    const { out } = await capture(() => main(["list"]));
    expect(out).toContain("aaa");
    expect(out).toContain("bbb");
    expect(out).not.toContain("ccc");
    const { out: forced } = await capture(() => main(["list", "--sort", "recent", "--limit", "10"]));
    expect(forced).toContain("ccc");
  });

  it("import-lines reads a text file of commands with dry-run support", async () => {
    const txt = path.join(homeDir, "commands.txt");
    writeFileSync(txt, "# mes commandes\ngit status\nls -la\ngit status\n", "utf8");

    const { out: dry } = await capture(() => main(["import-lines", txt, "--dry-run", "-t", "old"]));
    expect(dry).toContain("2 snippet(s) would be imported");
    expect(store().size()).toBe(0);

    const { code, out } = await capture(() => main(["import-lines", txt, "-t", "old", "-l", "bash"]));
    expect(code).toBe(0);
    expect(out).toContain("Imported 2 snippet(s)");
    const all = store().all();
    expect(all.map((s) => s.content).sort()).toEqual(["git status", "ls -la"]);
    expect(all.every((s) => s.tags.includes("old"))).toBe(true);
    expect(all.every((s) => s.language === "bash")).toBe(true);

    const empty = path.join(homeDir, "vide.txt");
    writeFileSync(empty, "\n# que des commentaires\n", "utf8");
    expect(await main(["import-lines", empty])).toBe(1);
  });

  it("show --json exposes the snippet without touching the counter", async () => {
    await capture(() => main(["add", "regarde moi", "contenu"]));
    const id = idByTitle("regarde moi");
    const { code, out } = await capture(() => main(["show", id, "--json", "--no-track"]));
    expect(code).toBe(0);
    const parsed = JSON.parse(out) as { title: string; useCount: number };
    expect(parsed.title).toBe("regarde moi");
    expect(parsed.useCount).toBe(0);
  });

  it("similar finds near duplicates and validates the threshold", async () => {
    await capture(() => main(["add", "reset un", "git reset --hard origin/main"]));
    await capture(() => main(["add", "reset deux", "git reset --hard origin/main!"]));
    await capture(() => main(["add", "autre", "SELECT 1"]));

    const { code, out } = await capture(() => main(["similar"]));
    expect(code).toBe(0);
    expect(out).toContain("reset un");
    expect(out).toContain("reset deux");
    expect(out).not.toContain("autre");

    const { out: json } = await capture(() => main(["similar", "0.9", "--json"]));
    const groups = JSON.parse(json) as Array<{ snippets: Array<{ title: string }> }>;
    expect(groups).toHaveLength(1);

    expect(await main(["similar", "1.5"])).toBe(1);
    expect(await main(["similar", "abc"])).toBe(1);
  });

  it("dedupe removes duplicates with dry-run preview", async () => {
    await capture(() => main(["add", "copy one", "same content"]));
    await capture(() => main(["add", "copy two", "same content"]));
    await capture(() => main(["add", "different", "other"]));
    const { out: dry } = await capture(() => main(["dedupe", "--dry-run"]));
    expect(dry).toContain("1 snippet(s) would be removed");
    expect(store().size()).toBe(3);
    const { out: applied } = await capture(() => main(["dedupe"]));
    expect(applied).toContain("copy two");
    expect(applied).toContain("Removed 1 duplicate(s)");
    expect(store().size()).toBe(2);
    const { out: again } = await capture(() => main(["dedupe"]));
    expect(again).toContain("No duplicate content found");
  });

  it("list --since keeps only snippets updated after the duration", async () => {
    await capture(() => main(["add", "old entry", "1"]));
    await capture(() => main(["add", "fresh entry", "2"]));
    const data = JSON.parse(readFileSync(storeFile, "utf8")) as {
      version: number;
      snippets: Array<{ title: string; updatedAt: string }>;
    };
    const old = new Date(Date.now() - 10 * 86_400_000).toISOString();
    for (const snippet of data.snippets) {
      if (snippet.title === "old entry") snippet.updatedAt = old;
    }
    writeFileSync(storeFile, JSON.stringify(data), "utf8");

    const { code, out } = await capture(() => main(["list", "--since", "1d"]));
    expect(code).toBe(0);
    expect(out).toContain("fresh entry");
    expect(out).not.toContain(" old entry ");

    const { out: wide } = await capture(() => main(["list", "--since", "30d"]));
    expect(wide).toContain("old entry");
    expect(wide).toContain("fresh entry");

    expect(await main(["list", "--since", "nope"])).toBe(1);
    expect(await main(["list", "--since", "1s"])).toBe(1);
  });

  it("history shows nothing before the first sync and entries after it", async () => {
    const { out: empty } = await capture(() => main(["history"]));
    expect(empty).toContain("No history yet");

    await capture(() => main(["add", "premier", "contenu"]));
    sync(homeDir, { message: "point initial" });
    const { out } = await capture(() => main(["history"]));
    expect(out).toContain("point initial");
    const { code, out: json } = await capture(() => main(["history", "--json"]));
    expect(code).toBe(0);
    const entries = JSON.parse(json) as Array<{ message: string }>;
    expect(entries[0]?.message).toBe("point initial");
  });

  it("doctor reports a healthy setup and flags a corrupted store", async () => {
    await capture(() => main(["add", "sain", "ok"]));
    const { code, out } = await capture(() => main(["doctor"]));
    expect(code).toBe(0);
    expect(out).toContain("data dir");
    expect(out).toContain("store");
    expect(out).toContain("0 error(s)");

    writeFileSync(storeFile, "{corrompu", "utf8");
    const { out: broken } = await capture(() => main(["doctor"]));
    expect(broken).toContain("error");
    const { out: json } = await capture(() => main(["doctor", "--json"]));
    const parsed = JSON.parse(json) as { ok: boolean; checks: Array<{ status: string }> };
    expect(parsed.ok).toBe(false);
    expect(parsed.checks.some((c) => c.status === "error")).toBe(true);
  });

  it("recover lists and restores backups", async () => {
    await capture(() => main(["add", "keep me", "good"]));
    await capture(() => main(["add", "second", "still good"]));
    const { code: listCode, out: listOut } = await capture(() => main(["recover"]));
    expect(listCode).toBe(0);
    expect(listOut).toContain("bak1");
    const { code: restoreCode, out: restoreOut } = await capture(() => main(["recover", "--from", "1"]));
    expect(restoreCode).toBe(0);
    expect(restoreOut).toContain("Restored");
    expect(store().size()).toBe(1);
  });

  it("list --lang filters by language", async () => {
    await capture(() => main(["add", "bash thing", "echo", "-l", "bash"]));
    await capture(() => main(["add", "sql thing", "SELECT", "-l", "sql"]));
    const { code, out } = await capture(() => main(["list", "--lang", "sql"]));
    expect(code).toBe(0);
    expect(out).toContain("sql thing");
    expect(out).not.toContain(" bash thing ");
  });

  it("rm requires --force", async () => {
    await capture(() => main(["add", "victim", "data"]));
    const id = idByTitle("victim");
    expect(await main(["rm", id])).toBe(1);
    expect(store().size()).toBe(1);
    expect(await main(["rm", id, "--force"])).toBe(0);
    expect(store().size()).toBe(0);
  });

  it("rm handles several ids and reports failures individually", async () => {
    await capture(() => main(["add", "one", "1"]));
    await capture(() => main(["add", "two", "2"]));
    await capture(() => main(["add", "three", "3"]));
    const idOne = idByTitle("one");
    const idTwo = idByTitle("two");
    const badCode = await main(["rm", idOne, "zzzzzzzz", idTwo, "--force"]);
    expect(badCode).toBe(1);
    expect(store().size()).toBe(1);
    const { err } = await capture(() => main(["rm", "zzzzzzzz", "--force"]));
    expect(err).toContain("No snippet matches");
  });

  it("tag add and tag rm round trip", async () => {
    await capture(() => main(["add", "tagged", "c"]));
    const id = store().all()[0]!.id;
    expect(await main(["tag", "add", id, "one", "two"])).toBe(0);
    expect(store().all()[0]!.tags).toEqual(["one", "two"]);
    expect(await main(["tag", "rm", id, "one"])).toBe(0);
    expect(store().all()[0]!.tags).toEqual(["two"]);
  });

  it("pin and unpin move a snippet to the top of lists", async () => {
    await capture(() => main(["add", "first plain", "1"]));
    await capture(() => main(["add", "second plain", "2"]));
    const id = idByTitle("second plain");
    const { out } = await capture(() => main(["pin", id]));
    expect(out).toContain("Pinned");
    const { out: listed } = await capture(() => main(["list"]));
    expect(listed.indexOf("second plain")).toBeLessThan(listed.indexOf("first plain"));
    expect(listed).toContain("* second plain");
    const { out: unpinned } = await capture(() => main(["unpin", id]));
    expect(unpinned).toContain("Unpinned");
  });

  it("recent and stats accept tag and lang filters", async () => {
    await capture(() => main(["add", "bash a", "1", "-t", "ops", "-l", "bash"]));
    await capture(() => main(["add", "sql a", "2", "-t", "ops", "-l", "sql"]));
    await capture(() => main(["add", "bash b", "3", "-t", "misc", "-l", "bash"]));

    const { out: recent } = await capture(() => main(["recent", "5", "--tag", "ops", "--lang", "sql"]));
    expect(recent).toContain("sql a");
    expect(recent).not.toContain("bash a");

    const { out: statsOut } = await capture(() => main(["stats", "--lang", "bash"]));
    expect(statsOut).toContain("snippets: 2 of 3");
    expect(statsOut).toContain("top tags");

    const { out: statsJson } = await capture(() => main(["stats", "--tag", "ops", "--json"]));
    const parsed = JSON.parse(statsJson) as { count: number; topTags: Array<{ tag: string; count: number }> };
    expect(parsed.count).toBe(2);
    expect(parsed.topTags[0]).toEqual({ tag: "ops", count: 2 });
  });

  it("recent lists newest creations first with a limit", async () => {
    await capture(() => main(["add", "old one", "1"]));
    await new Promise((resolve) => setTimeout(resolve, 5));
    await capture(() => main(["add", "new one", "2"]));
    const { code, out } = await capture(() => main(["recent", "1"]));
    expect(code).toBe(0);
    expect(out).toContain("new one");
    expect(out).not.toContain(" old one ");
    expect(out).toContain("newest first");
    expect(await main(["recent", "abc"])).toBe(1);
  });

  it("search finds matches", async () => {
    await capture(() => main(["add", "kubernetes apply", "kubectl apply -f .", "-t", "k8s"]));
    const { code, out } = await capture(() => main(["search", "k8s"]));
    expect(code).toBe(0);
    expect(out).toContain("kubernetes apply");
  });

  it("find is an alias of search and fuzzy matches", async () => {
    await capture(() => main(["add", "docker cleanup", "docker system prune -af"]));
    const { code, out } = await capture(() => main(["find", "dkcln"]));
    expect(code).toBe(0);
    expect(out).toContain("docker cleanup");
  });

  it("search --tag narrows results by tags", async () => {
    await capture(() => main(["add", "docker cleanup", "docker prune", "-t", "docker"]));
    await capture(() => main(["add", "docker in prod", "kubectl", "-t", "docker", "prod"]));
    const { code, out } = await capture(() => main(["search", "docker", "-t", "prod"]));
    expect(code).toBe(0);
    expect(out).toContain("docker in prod");
    expect(out).not.toContain("docker cleanup");
  });

  it("related lists snippets sharing tags", async () => {
    await capture(() => main(["add", "one", "c1", "-t", "shared"]));
    await capture(() => main(["add", "two", "c2", "-t", "shared", "other"]));
    const id = idByTitle("one");
    const { code, out } = await capture(() => main(["related", id]));
    expect(code).toBe(0);
    expect(out).toContain("two");
    expect(out).toContain("1 related snippet(s)");
  });

  it("related json output contains the shared tags", async () => {
    await capture(() => main(["add", "one", "c1", "-t", "alpha"]));
    await capture(() => main(["add", "two", "c2", "-t", "alpha"]));
    const id = idByTitle("one");
    const { code, out } = await capture(() => main(["related", id, "--json"]));
    expect(code).toBe(0);
    const parsed = JSON.parse(out) as Array<{ snippet: { title: string }; shared: string[] }>;
    expect(parsed[0]!.snippet.title).toBe("two");
    expect(parsed[0]!.shared).toEqual(["alpha"]);
  });

  it("export - writes the bundle to stdout", async () => {
    await capture(() => main(["add", "streamed", "via pipes", "-t", "io"]));
    const { code, out } = await capture(() => main(["export", "-", "--format", "json"]));
    expect(code).toBe(0);
    const bundle = JSON.parse(out) as { deugal: number; snippets: unknown[] };
    expect(bundle.deugal).toBe(1);
    expect(bundle.snippets).toHaveLength(1);
    const { code: yamlCode, out: yamlOut } = await capture(() => main(["export", "-", "-f", "yaml"]));
    expect(yamlCode).toBe(0);
    expect(yamlOut).toContain("deugal: 1");
  });

  it("import - reads the bundle from piped stdin", async (context) => {
    const distCli = path.join(import.meta.dirname, "..", "dist", "cli.js");
    if (!existsSync(distCli)) {
      context.skip();
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, [distCli, "import", "-"], {
        env: { ...process.env, DEUGAL_HOME: homeDir },
        stdio: ["pipe", "ignore", "pipe"],
      });
      child.stdin.end('{"snippets":[{"title":"piped import","content":"works"}]}');
      let stderr = "";
      child.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      child.on("error", reject);
      child.on("close", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`import failed: ${stderr}`));
      });
    });
    const imported = store().all().find((s) => s.title === "piped import");
    expect(imported?.content).toBe("works");
  });

  it("export csv and reimport it into a fresh store", async () => {
    await capture(() => main(["add", "avec, virgule", "echo \"hi\"", "-t", "csv", "-l", "bash"]));
    const { code, out } = await capture(() => main(["export", "-", "-f", "csv"]));
    expect(code).toBe(0);
    expect(out.split("\n")[0]).toBe("title,content,tags,language,description");

    const csvFile = path.join(homeDir, "export.csv");
    expect(await main(["export", csvFile])).toBe(0);
    const raw = readFileSync(csvFile, "utf8");
    expect(raw).toContain('"avec, virgule"');

    const secondHome = mkdtempSync(path.join(os.tmpdir(), "deugal-cli-csv-"));
    try {
      process.env.DEUGAL_HOME = secondHome;
      expect(await main(["import", csvFile])).toBe(0);
      const fresh = new SnippetStore(path.join(secondHome, "snippets.json"));
      const imported = fresh.all()[0]!;
      expect(imported.title).toBe("avec, virgule");
      expect(imported.content).toBe('echo "hi"');
      expect(imported.tags).toEqual(["csv"]);
      expect(imported.language).toBe("bash");
    } finally {
      process.env.DEUGAL_HOME = homeDir;
      rmSync(secondHome, { recursive: true, force: true });
    }
  });

  it("run --dry-run shows the command without executing it", async () => {
    await capture(() => main(["add", "echo test", "echo deugal-run-test"]));
    const id = idByTitle("echo test");
    const { code, out } = await capture(() => main(["run", id, "--dry-run"]));
    expect(code).toBe(0);
    expect(out).toContain("echo deugal-run-test");
    expect(store().all()[0]!.useCount).toBe(0);
  });

  it("run executes a harmless command and counts the usage", async () => {
    await capture(() => main(["add", "node print", `node -e "console.log('sortie-run')"`]));
    const id = idByTitle("node print");
    const { code, out } = await capture(() => main(["run", id]));
    expect(code).toBe(0);
    expect(out).toContain("sortie-run");
    expect(store().all()[0]!.useCount).toBe(1);
  });

  it("run refuses a risky command without --yes", async () => {
    await capture(() => main(["add", "dangereux", "git reset --hard"]));
    const id = idByTitle("dangereux");
    const { code, err } = await capture(() => main(["run", id]));
    expect(code).toBe(1);
    expect(err).toContain("Risky command refused");
    expect(err).toContain("perte des modifications");
  });

  it("run reports a failing command with its exit code", async () => {
    await capture(() => main(["add", "echec", `node -e "process.exit(4)"`]));
    const id = idByTitle("echec");
    const { code, err } = await capture(() => main(["run", id]));
    expect(code).toBe(1);
    expect(err).toContain("exited with code 4");
  });

  it("run rejects an unknown id", async () => {
    expect(await main(["run", "zzzzzzzz"])).toBe(1);
  });

  it("export-postman writes a collection reimportable by import-postman", async () => {
    const file = path.join(homeDir, "login.sh");
    writeFileSync(
      file,
      "curl -X POST 'https://api.demo.test/login' -H 'Content-Type: application/json' -d '{\"u\":\"a\"}'",
      "utf8",
    );
    await capture(() => main(["add-curl", file, "-t", "auth"]));
    await capture(() => main(["add", "git status", "git status"]));

    const collectionFile = path.join(homeDir, "out.postman.json");
    const { code, out } = await capture(() => main(["export-postman", collectionFile]));
    expect(code).toBe(0);
    expect(out).toContain("Exported 1 request(s)");
    expect(out).toContain("1 snippet(s) skipped");

    const raw = JSON.parse(readFileSync(collectionFile, "utf8")) as {
      info: { schema: string };
      item: Array<{ name: string; item: unknown[] }>;
    };
    expect(raw.info.schema).toContain("v2.1.0");
    expect(raw.item[0]?.name).toBe("auth");

    const secondHome = mkdtempSync(path.join(os.tmpdir(), "deugal-postman-rt-"));
    try {
      process.env.DEUGAL_HOME = secondHome;
      expect(await main(["import-postman", collectionFile])).toBe(0);
      const fresh = new SnippetStore(path.join(secondHome, "snippets.json"));
      const imported = fresh.all();
      expect(imported).toHaveLength(1);
      expect(imported[0]!.content).toContain("curl -X POST");
      expect(imported[0]!.content).toContain("https://api.demo.test/login");
    } finally {
      process.env.DEUGAL_HOME = homeDir;
      rmSync(secondHome, { recursive: true, force: true });
    }
  });

  it("export-postman fails when nothing is a curl command", async () => {
    await capture(() => main(["add", "git status", "git status"]));
    const target = path.join(homeDir, "vide.json");
    const { code, err } = await capture(() => main(["export-postman", target]));
    expect(code).toBe(1);
    expect(err).toContain("No exportable snippet");
  });

  it("import-postman imports a collection with folder tags and dry-run", async () => {
    const file = path.join(homeDir, "collection.json");
    writeFileSync(
      file,
      JSON.stringify({
        info: { name: "Demo" },
        item: [
          {
            name: "Auth",
            item: [{ name: "Login", request: { method: "POST", url: "https://api.demo.test/login", body: { raw: "{}" } } }],
          },
        ],
      }),
      "utf8",
    );
    const { out: dry } = await capture(() => main(["import-postman", file, "--dry-run"]));
    expect(dry).toContain("1 snippet(s) would be imported");
    expect(dry).toContain("Auth / Login");
    expect(store().size()).toBe(0);

    const { code, out } = await capture(() => main(["import-postman", file, "-t", "projet"]));
    expect(code).toBe(0);
    expect(out).toContain("Imported 1 snippet(s)");
    const [snippet] = store().all();
    expect(snippet!.title).toBe("Auth / Login");
    expect(snippet!.content).toContain("curl -X POST");
    expect(snippet!.tags).toEqual(expect.arrayContaining(["postman", "auth", "projet"]));
  });

  it("import-postman rejects a non collection file", async () => {
    const file = path.join(homeDir, "pas-une-collection.json");
    writeFileSync(file, '{"hello":"world"}', "utf8");
    const { code, err } = await capture(() => main(["import-postman", file]));
    expect(code).toBe(1);
    expect(err).toContain("Collection v2.1");
  });

  it("add-curl stores a curl command with detected title and tags", async () => {
    const file = path.join(homeDir, "request.sh");
    writeFileSync(
      file,
      "curl -X POST 'https://api.example.com/api/votes' -H 'Content-Type: application/json' -d '{\"vote\":1}'",
      "utf8",
    );
    const { code, out } = await capture(() => main(["add-curl", file, "-t", "projet"]));
    expect(code).toBe(0);
    expect(out).toContain("POST /api/votes");
    const [snippet] = store().all();
    expect(snippet!.language).toBe("bash");
    expect(snippet!.tags).toEqual(
      expect.arrayContaining(["curl", "api", "post", "api.example.com", "projet"]),
    );
    expect(snippet!.content).toContain("curl -X POST");
  });

  it("add-curl rejects a file that is not a curl command", async () => {
    const file = path.join(homeDir, "pas-curl.txt");
    writeFileSync(file, "git status\n", "utf8");
    const { code, err } = await capture(() => main(["add-curl", file]));
    expect(code).toBe(1);
    expect(err).toContain("curl");
  });

  it("add-curl reports a missing file clearly", async () => {
    const missing = path.join(homeDir, "absent.sh");
    const { err } = await capture(() => main(["add-curl", missing]));
    expect(err).toContain("File not found");
  });

  it("search --regex and --case-sensitive work together", async () => {
    await capture(() => main(["add", "Deploy prod", "rsync -avz ./dist/ host:/var/www"]));
    await capture(() => main(["add", "deploy test", "kubectl apply -f k8s/"]));
    expect((await capture(() => main(["search", "^deploy", "--regex"]))).out).toContain("deploy test");
    const strict = await capture(() => main(["search", "^Deploy", "--regex", "--case-sensitive"]));
    expect(strict.out).toContain("Deploy prod");
    expect(strict.out).not.toContain("deploy test");
    expect(await main(["search", "[invalide", "--regex"])).toBe(1);
  });

  it("export filters by tag, lang and since", async () => {
    await capture(() => main(["add", "tagged bash", "echo hi", "-t", "core", "-l", "bash"]));
    await capture(() => main(["add", "tagged sql", "SELECT 1", "-t", "core", "-l", "sql"]));
    await capture(() => main(["add", "other bash", "ls", "-l", "bash"]));

    const tagged = await capture(() => main(["export", "-", "--tag", "core"]));
    const parsedTagged = JSON.parse(tagged.out) as { snippets: Array<{ title: string }> };
    expect(parsedTagged.snippets.map((s) => s.title).sort()).toEqual(["tagged bash", "tagged sql"]);

    const byLang = await capture(() => main(["export", "-", "--lang", "sql"]));
    const parsedLang = JSON.parse(byLang.out) as { snippets: Array<{ title: string }> };
    expect(parsedLang.snippets.map((s) => s.title)).toEqual(["tagged sql"]);

    const byBoth = await capture(() => main(["export", "-", "--tag", "core", "--lang", "bash"]));
    const parsedBoth = JSON.parse(byBoth.out) as { snippets: Array<{ title: string }> };
    expect(parsedBoth.snippets.map((s) => s.title)).toEqual(["tagged bash"]);

    const since = await capture(() => main(["export", "-", "--since", "1h"]));
    const parsedSince = JSON.parse(since.out) as { snippets: unknown[] };
    expect(parsedSince.snippets).toHaveLength(3);

    const empty = await capture(() => main(["export", "-", "--tag", "absent"]));
    const parsedEmpty = JSON.parse(empty.out) as { snippets: unknown[] };
    expect(parsedEmpty.snippets).toEqual([]);
  });

  it("export then import round trip preserves snippets", async () => {
    await capture(() => main(["add", "round", "trip", "-t", "rt"]));
    const exportFile = path.join(homeDir, "out.json");
    expect(await main(["export", exportFile])).toBe(0);
    const exported = JSON.parse(readFileSync(exportFile, "utf8")) as { deugal: number; snippets: unknown[] };
    expect(exported.deugal).toBe(1);
    expect(exported.snippets).toHaveLength(1);

    const secondHome = mkdtempSync(path.join(os.tmpdir(), "deugal-cli-2-"));
    try {
      process.env.DEUGAL_HOME = secondHome;
      const fresh = new SnippetStore(path.join(secondHome, "snippets.json"));
      expect(await main(["import", exportFile])).toBe(0);
      expect(fresh.all()[0]!.title).toBe("round");
      expect(await main(["import", exportFile])).toBe(0);
      expect(fresh.size()).toBe(1);
      expect(await main(["import", exportFile, "--overwrite"])).toBe(0);
      expect(fresh.size()).toBe(1);
    } finally {
      process.env.DEUGAL_HOME = homeDir;
      rmSync(secondHome, { recursive: true, force: true });
    }
  });

  it("commands succeed on an empty store", async () => {
    expect(await main(["list"])).toBe(0);
    expect(await main(["tags"])).toBe(0);
    expect(await main(["stats"])).toBe(0);
    expect(await main(["search", "anything"])).toBe(0);
  });
});
