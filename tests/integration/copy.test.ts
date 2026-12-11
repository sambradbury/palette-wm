import { afterEach, beforeEach, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import yaml from "js-yaml";
import type { ProjectConfig } from "../../src/lib/config.js";

const cli = join(import.meta.dir, "../../src/cli.ts");
let home: string;

beforeEach(() => { home = mkdtempSync(join(tmpdir(), "palette-copy-")); });
afterEach(() => rmSync(home, { recursive: true, force: true }));

function pal(...args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], {
    env: { ...process.env, PALETTE_HOME: home }, encoding: "utf8",
  });
}

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.org", "-c", "commit.gpgSign=false", ...args], {
    cwd, encoding: "utf8", stdio: "pipe",
  }).trim();
}

function config(project: string) {
  return yaml.load(readFileSync(join(home, project, ".palette.yaml"), "utf8")) as ProjectConfig;
}

test("copies repo membership, aliases and agent settings into independent worktrees", () => {
  expect(pal("init", "palettea", "--instructions", "Run lint", "--agent-file", "TEAM.md").status).toBe(0);
  for (const name of ["api", "web"]) {
    const origin = join(home, `${name}-origin`);
    const clone = join(home, `${name}-clone`);
    git(home, "init", "-b", "main", origin);
    git(origin, "commit", "--allow-empty", "-m", "base");
    git(home, "clone", origin, clone);
    expect(pal("add", "palettea", clone, "--name", name).status).toBe(0);
  }
  expect(pal("add", "palettea", join(home, "api-clone"), "--name", "api(v2)", "--branch", "preview").status).toBe(0);
  const api = join(home, "palettea", "api");
  git(api, "commit", "--allow-empty", "-m", "source-only commit");
  writeFileSync(join(api, "notes"), "in progress");
  const before = config("palettea");

  expect(pal("copy", "palettea", "paletteb").status).toBe(0);
  const copied = config("paletteb");
  expect(copied).toMatchObject({ name: "paletteb", instructions: "Run lint", agent_file: "TEAM.md" });
  expect(Object.keys(copied.repos)).toEqual(Object.keys(before.repos));
  for (const [name, repo] of Object.entries(before.repos)) {
    const worktree = join(home, "paletteb", name);
    const branch = name === "api(v2)" ? "paletteb-api(v2)" : "paletteb";
    expect(copied.repos[name]).toEqual({ origin: repo.origin, branch });
    expect(git(worktree, "branch", "--show-current")).toBe(branch);
    expect(git(worktree, "rev-parse", "HEAD")).toBe(git(repo.origin, "rev-parse", "main"));
    expect(git(worktree, "rev-parse", "--git-common-dir")).toBe(git(join(home, "palettea", name), "rev-parse", "--git-common-dir"));
  }
  expect(config("palettea")).toEqual(before);
  expect(git(api, "branch", "--show-current")).toBe("palettea");
  expect(readFileSync(join(api, "notes"), "utf8")).toBe("in progress");
  expect(existsSync(join(home, "paletteb", "api", "notes"))).toBe(false);
  expect(readFileSync(join(home, "paletteb", "TEAM.md"), "utf8")).toContain("Run lint");
  const workspace = JSON.parse(readFileSync(join(home, "paletteb", "paletteb.code-workspace"), "utf8"));
  expect(workspace.folders).toEqual(Object.keys(before.repos).map(path => ({ path })));
});

test("copies an empty project but never replaces an existing destination", () => {
  expect(pal("init", "palettea").status).toBe(0);
  expect(pal("copy", "palettea", "paletteb").status).toBe(0);
  expect(config("paletteb")).toEqual({ name: "paletteb", repos: {} });
  writeFileSync(join(home, "paletteb", "AGENTS.md"), "keep");
  expect(pal("copy", "palettea", "paletteb").status).toBe(1);
  expect(readFileSync(join(home, "paletteb", "AGENTS.md"), "utf8")).toBe("keep");
});

test("a missing source does not create a destination", () => {
  expect(pal("copy", "missing", "paletteb").status).toBe(1);
  expect(existsSync(join(home, "paletteb"))).toBe(false);
});
