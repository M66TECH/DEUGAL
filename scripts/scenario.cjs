const { execFileSync } = require("node:child_process");
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");

const home = path.join(os.tmpdir(), "deugal-scenario-" + Date.now());
fs.mkdirSync(home, { recursive: true });
const env = { ...process.env, DEUGAL_HOME: home, NO_COLOR: "1", FORCE_COLOR: "0" };
const cli = path.join(__dirname, "..", "dist", "cli.js");
const results = [];
let failures = 0;

function run(args, opts = {}) {
  try {
    const out = execFileSync(process.execPath, [cli, ...args], {
      env,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
      input: opts.input,
    });
    return { code: 0, out, err: "" };
  } catch (err) {
    return { code: err.status ?? 1, out: err.stdout ?? "", err: err.stderr ?? "" };
  }
}

function check(label, condition, detail) {
  if (condition) {
    results.push(`  ok    ${label}`);
  } else {
    failures += 1;
    results.push(`  FAIL  ${label}${detail ? `\n        ${String(detail).trim().split("\n").slice(0, 6).join("\n        ")}` : ""}`);
  }
}

function store() {
  return JSON.parse(fs.readFileSync(path.join(home, "snippets.json"), "utf8")).snippets;
}

function idOf(title) {
  const found = store().find((s) => s.title === title);
  if (!found) throw new Error(`titre introuvable: ${title}`);
  return found.id;
}

const countRows = (out) => (out.match(/^[a-z0-9]{8}\s/gm) || []).length;

console.log("== Scenario usage reel ==\n");

check("ajout simple", run(["add", "purge docker", "docker system prune -af", "-t", "docker", "-l", "bash"]).code === 0);
check("ajout avec tags multiples", run(["add", "reset dur", "git reset --hard origin/main", "-t", "git,urgence"]).code === 0);
check("ajout sql", run(["add", "dump pg", "pg_dump -t users mydb > users.sql", "-t", "sql", "-l", "bash"]).code === 0);
check("ajout depuis stdin pipe", run(["add", "depuis pipe", "-t", "shell"], { input: "kubectl rollout restart deploy/api\n" }).code === 0);
check("doublon accepte", run(["add", "doublon", "docker system prune -af"]).code === 0);
check("5 snippets en base", store().length === 5, `taille=${store().length}`);

const list = run(["list"]);
check("list affiche 5 lignes", countRows(list.out) === 5, `lignes=${countRows(list.out)}`);
check("list affiche le total", list.out.includes("5 snippet(s)"), list.out);

check("search trouve", run(["search", "docker"]).out.includes("purge docker"));

const fuzzy = run(["find", "pgdo"]);
check("fuzzy pgdo trouve purge docker", fuzzy.out.includes("purge docker"), fuzzy.out);

check("fuzzy ne matche pas une fausse sous-sequence", run(["find", "dkrpg"]).out.includes("No snippet matches"));

check("regex trouve reset", run(["search", "^git\\s+reset", "--regex"]).out.includes("reset dur"));

const byTag = run(["list", "--tag", "urgence"]);
check("filtre tag", byTag.out.includes("reset dur") && !byTag.out.includes("purge docker"), byTag.out);

const pipeId = idOf("depuis pipe");
check("show par prefixe", run(["show", pipeId.slice(0, 4)]).out.includes("depuis pipe"));

const use = run(["use", pipeId]);
check("use sort le contenu brut", use.out.includes("kubectl rollout restart"), use.out);
check("use compte l usage", store().find((s) => s.id === pipeId).useCount === 1);

const before = store().find((s) => s.id === pipeId).useCount;
run(["use", pipeId, "--no-track"]);
check("use no-track ne compte pas", store().find((s) => s.id === pipeId).useCount === before);

const tagAdd = run(["tag", "add", pipeId, "k8s", "prod"]);
check("tag add", tagAdd.out.includes("k8s") && tagAdd.out.includes("prod"), tagAdd.out);
check("tag rename", run(["tag", "rename", "urgence", "urgent"]).out.includes("1 snippet"));

const tags = run(["tags"]);
check("tags liste", tags.out.includes("docker") && tags.out.includes("urgent"), tags.out);

run(["tag", "add", idOf("dump pg"), "k8s"]);
const related = run(["related", pipeId]);
check("related trouve les autres snippets k8s", related.code === 0 && related.out.includes("dump pg"), related.out);

check("pin", run(["pin", pipeId]).code === 0);
const pinnedList = run(["list"]);
check(
  "epingle en tete malgre un tri alpha",
  pinnedList.out.indexOf("depuis pipe") < pinnedList.out.indexOf("doublon"),
  pinnedList.out,
);

const stats = run(["stats", "--tag", "docker"]);
check("stats filtre par tag", stats.out.includes("snippets: 1 of 5"), stats.out);

const statsAll = run(["stats"]);
check("stats global compte les usages", statsAll.out.includes("uses:"), statsAll.out);

const recent = run(["recent", "2"]);
check("recent limite a 2", countRows(recent.out) === 2 && recent.out.includes("newest first"), recent.out);

const simi = run(["similar"]);
check("similar trouve le doublon", simi.out.includes("purge docker") && simi.out.includes("doublon"), simi.out);

check("dedupe dry-run", run(["dedupe", "--dry-run"]).out.includes("would be removed"));
check("dedupe applique", run(["dedupe"]).out.includes("Removed 1 duplicate"));
check("taille apres dedupe", store().length === 4, `taille=${store().length}`);

const csv = path.join(home, "export.csv");
check("export csv", run(["export", csv]).code === 0);
check("csv entete", fs.readFileSync(csv, "utf8").split("\n")[0] === "title,content,tags,language,description");
check("export yaml stdout", run(["export", "-", "-f", "yaml"]).out.includes("deugal: 1"));

const linesFile = path.join(home, "cmds.txt");
fs.writeFileSync(linesFile, "# mes commandes\nls -la\ndf -h\n", "utf8");
check("import-lines", run(["import-lines", linesFile, "-t", "base"]).out.includes("Imported 2"));

const curlFile = path.join(home, "req.sh");
fs.writeFileSync(curlFile, "curl -X POST 'https://api.demo.test/api/x' -d 'k=v'", "utf8");
const curl = run(["add-curl", curlFile, "-t", "demo"]);
check("add-curl titre detecte", curl.out.includes("POST /api/x"), curl.out);
check(
  "add-curl tags detectees",
  store().some((s) => s.title === "POST /api/x" && s.tags.includes("api.demo.test") && s.tags.includes("demo")),
);

check("doctor sans erreur", run(["doctor"]).out.includes("0 error(s)"));

const runSnippet = run(["add", "echo scenario", "echo sortie-scenario"]);
check("ajout pour run", runSnippet.code === 0, runSnippet.err);
const runId = idOf("echo scenario");
const dryRun = run(["run", runId, "--dry-run"]);
check("run dry-run n execute pas", dryRun.code === 0 && dryRun.out.includes("sortie-scenario"));
const executed = run(["run", runId]);
check("run execute la commande", executed.code === 0 && executed.out.includes("sortie-scenario"), executed.err);
const riskyAdd = run(["add", "risque", "git reset --hard"]);
check("ajout commande risquee", riskyAdd.code === 0, riskyAdd.err);
const refused = run(["run", idOf("risque")]);
check("run refuse une commande risquee", refused.code === 1 && refused.err.includes("Risky command refused"), refused.err);
run(["rm", idOf("risque"), idOf("echo scenario"), "--force"]);

check("migrate sur store sain", run(["migrate", "--dry-run"]).out.includes("already healthy"));

const sync = run(["sync", "-m", "sauvegarde"]);
check("sync cree et committe", sync.out.includes("Committed") || sync.out.includes("Initialized"), sync.out);
check("history apres sync", run(["history"]).out.includes("sauvegarde"));
check("sync idempotent", run(["sync"]).out.includes("Nothing to commit"));

const bad = run(["show", "zzzzzzzz"]);
check("show inconnu exit 1", bad.code === 1, `code=${bad.code}`);
check("show inconnu message clair", bad.err.includes("No snippet matches"));

check("search sans resultat exit 0", run(["search", "inexistantxyz"]).code === 0);
check("list --limit 2", countRows(run(["list", "--limit", "2"]).out) === 2);
check("list --limit abc exit 1", run(["list", "--limit", "abc"]).code === 1);

check("config affiche editor", run(["config"]).out.includes("editor:"));
check("config set valide", run(["config", "set", "sort", "alpha"]).code === 0);
check("config set invalide exit 1", run(["config", "set", "sort", "nimportequoi"]).code === 1);
check("config reset", run(["config", "reset"]).code === 0);

check("candidates trouve docker", run(["candidates", "do"]).out.includes("purge docker"));
check("completions powershell", run(["completions", "powershell"]).out.includes("Register-ArgumentCompleter"));
check("completions bash", run(["completions", "bash"]).out.includes("complete -F"));
check("completions shell inconnu exit 1", run(["completions", "fish"]).code === 1);

check("rm sans force refuse", run(["rm", pipeId]).code === 1);
check("rm avec force", run(["rm", pipeId, "--force"]).code === 0);
check("rm retire bien", store().every((s) => s.id !== pipeId));

console.log(results.join("\n"));
console.log(`\n${results.length - failures}/${results.length} verifications ok, ${failures} echec(s)`);
if (failures > 0) process.exitCode = 1;
