import {
  constants, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync,
  readlinkSync, rmSync, symlinkSync, type Dirent,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";

function matchPattern(pattern: string, filename: string): boolean {
  const regex = new RegExp(
    "^" + pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*") + "$"
  );
  return regex.test(filename);
}

export function copyFiles(originPath: string, worktreePath: string, patterns: string[]): void {
  if (patterns.length === 0) return;

  let entries: string[];
  try {
    entries = readdirSync(originPath, { withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => e.name);
  } catch {
    return;
  }

  for (const pattern of patterns) {
    const matched = entries.filter((name) => matchPattern(pattern, name));
    for (const name of matched) {
      const src = join(originPath, name);
      const dest = join(worktreePath, name);
      if (existsSync(dest)) continue;
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(src, dest);
      console.log(`  Copied ${name}`);
    }
  }
}

function detectPackageManager(repoPath: string): string | null {
  if (existsSync(join(repoPath, "bun.lock")) || existsSync(join(repoPath, "bun.lockb"))) return "bun install";
  if (existsSync(join(repoPath, "pnpm-lock.yaml"))) return "pnpm install";
  if (existsSync(join(repoPath, "yarn.lock"))) return "yarn install";
  if (existsSync(join(repoPath, "package-lock.json"))) return "npm install";
  if (existsSync(join(repoPath, "package.json"))) return "npm install";
  return null;
}

function copyDependencyTree(src: string, dest: string, originPath: string): void {
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const from = join(src, entry.name);
    const to = join(dest, entry.name);
    if (entry.isDirectory()) {
      mkdirSync(to);
      copyDependencyTree(from, to, originPath);
    } else if (entry.isFile()) {
      // Request a copy-on-write clone; copyFileSync falls back to a normal copy.
      copyFileSync(from, to, constants.COPYFILE_FICLONE);
    } else if (entry.isSymbolicLink()) {
      const target = readlinkSync(from);
      const pathInRepo = relative(originPath, resolve(src, target));
      if (isAbsolute(target) || isAbsolute(pathInRepo) || pathInRepo === ".." || pathInRepo.startsWith(`..${sep}`)) {
        throw new Error(`non-portable symlink: ${from}`);
      }
      symlinkSync(target, to);
    } else {
      throw new Error(`unsupported file: ${from}`);
    }
  }
}

function seedDependencyTree(originRoot: string, originDir: string, worktreeDir: string): void {
  const src = join(originDir, "node_modules");
  const dest = join(worktreeDir, "node_modules");
  try {
    if (!lstatSync(src, { throwIfNoEntry: false })?.isDirectory() ||
        lstatSync(dest, { throwIfNoEntry: false })) return;
    mkdirSync(dest);
  } catch (error) {
    console.warn(`  Skipping dependency copy: ${error}`);
    return;
  }

  try {
    copyDependencyTree(src, dest, originRoot);
    console.log(`  Copied ${relative(originRoot, src)} from the original repo`);
  } catch (error) {
    // Only remove the directory we created, never an existing worktree install.
    rmSync(dest, { recursive: true, force: true });
    console.warn(`  Installing without a dependency copy: ${error}`);
  }
}

function seedPackages(originRoot: string, originDir: string, worktreeDir: string): void {
  let entries: Dirent[];
  try {
    // Walk the fresh checkout, not the source's caches or build output.
    // Check each source directory before descending so a changed branch
    // cannot redirect discovery through a symlink in the original checkout.
    if (originDir !== originRoot && !lstatSync(originDir, { throwIfNoEntry: false })?.isDirectory()) return;
    entries = readdirSync(worktreeDir, { withFileTypes: true });
  } catch (error) {
    console.warn(`  Skipping dependency discovery in ${worktreeDir}: ${error}`);
    return;
  }

  if (originDir === originRoot || entries.some(e => e.name === "package.json" && e.isFile())) {
    seedDependencyTree(originRoot, originDir, worktreeDir);
  }
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name !== "node_modules" && entry.name !== ".git") {
      seedPackages(originRoot, join(originDir, entry.name), join(worktreeDir, entry.name));
    }
  }
}

export function runInstall(originPath: string, worktreePath: string): void {
  const cmd = detectPackageManager(worktreePath);
  if (!cmd) return;

  if (detectPackageManager(originPath) === cmd) seedPackages(originPath, originPath, worktreePath);
  const [bin, ...args] = cmd.split(" ");
  console.log(`  Running ${cmd}...`);
  const result = spawnSync(bin!, args, { cwd: worktreePath, stdio: "inherit" });
  if (result.status !== 0) {
    console.error(`  Install failed (exit ${result.status})`);
  }
}
