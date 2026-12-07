import { afterEach, beforeEach, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = join(import.meta.dir, "../../src/cli.ts");
let home: string;
let project: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "palette-reset-"));
  project = join(home, "project");
  mkdirSync(project);
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.org", "-c", "commit.gpgSign=false", ...args], {
    cwd, encoding: "utf8", stdio: "pipe",
  }).trim();
}

function addRepo(name: string, base: string) {
  const origin = join(home, `origin-${name}`);
  const clone = join(home, `clone-${name}`);
  const worktree = join(project, name);
  const branch = `feature/${name}`;
  git(home, "init", "-b", base, origin);
  git(origin, "commit", "--allow-empty", "-m", "base");
  git(home, "clone", origin, clone);
  git(clone, "worktree", "add", "-b", branch, worktree);
  git(worktree, "commit", "--allow-empty", "-m", "palette work");
  writeFileSync(join(origin, "upstream"), base);
  git(origin, "add", "upstream");
  git(origin, "commit", "-m", "new remote tip");
  return { origin, worktree, branch };
}

function configure(repos: Record<string, { branch: string }>) {
  writeFileSync(join(project, ".palette.yaml"), JSON.stringify({ name: "project", repos }));
}

function reset(cwd: string, ...flags: string[]) {
  return spawnSync(process.execPath, [cli, "reset", ...flags], {
    cwd, env: { ...process.env, PALETTE_HOME: home }, encoding: "utf8",
  });
}

test("checks out both configured branches at the new main and master tips", () => {
  const api = addRepo("api", "main");
  const ui = addRepo("ui", "master");
  configure({ api, ui });
  git(ui.worktree, "checkout", "-b", "other");
  const other = git(ui.worktree, "rev-parse", "HEAD");
  const nested = join(ui.worktree, "nested");
  mkdirSync(nested);

  const result = reset(nested);
  expect(result.status).toBe(0);
  for (const { worktree, branch, origin } of [api, ui]) {
    expect(git(worktree, "symbolic-ref", "--short", "HEAD")).toBe(branch);
    expect(git(worktree, "rev-parse", "HEAD")).toBe(git(origin, "rev-parse", "HEAD"));
    expect(readFileSync(join(worktree, "upstream"), "utf8")).toBe(git(origin, "symbolic-ref", "--short", "HEAD"));
  }
  expect(git(ui.worktree, "rev-parse", "other")).toBe(other);
});

test("reports missing and dirty worktrees without skipping later clean repos", () => {
  const dirty = addRepo("dirty", "main");
  const clean = addRepo("clean", "master");
  configure({ missing: { branch: "project" }, dirty, clean });
  const before = git(dirty.worktree, "rev-parse", "HEAD");
  writeFileSync(join(dirty.worktree, "upstream"), "unsaved");

  const result = reset(project);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("missing: Worktree missing");
  expect(result.stderr).toContain("dirty: Worktree has uncommitted changes");
  expect(git(dirty.worktree, "rev-parse", "HEAD")).toBe(before);
  expect(readFileSync(join(dirty.worktree, "upstream"), "utf8")).toBe("unsaved");
  expect(git(clean.worktree, "rev-parse", "HEAD")).toBe(git(clean.origin, "rev-parse", "HEAD"));
});

test.each(["-f", "--force"])("%s resets a dirty worktree without cleaning unrelated files", (flag) => {
  const api = addRepo("api", "main");
  configure({ api });
  const { worktree, branch, origin } = api;
  git(worktree, "checkout", "-b", "other");
  writeFileSync(join(worktree, "scratch"), "staged");
  git(worktree, "add", "scratch");
  writeFileSync(join(worktree, "scratch"), "unstaged");
  writeFileSync(join(worktree, "upstream"), "untracked collision");
  writeFileSync(join(worktree, "notes"), "keep me");

  expect(reset(project, flag).status).toBe(0);
  expect(git(worktree, "symbolic-ref", "--short", "HEAD")).toBe(branch);
  expect(git(worktree, "rev-parse", "HEAD")).toBe(git(origin, "rev-parse", "HEAD"));
  expect(readFileSync(join(worktree, "upstream"), "utf8")).toBe("main");
  expect(git(worktree, "status", "--porcelain")).toBe("?? notes");
  expect(readFileSync(join(worktree, "notes"), "utf8")).toBe("keep me");
});
