import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInstall } from "../../src/lib/setup.js";

describe("worktree dependency installation", () => {
  let dir: string, origin: string, worktree: string;

  function manifest(path: string, fields: Record<string, unknown>) {
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, "package.json"), JSON.stringify(fields));
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "palette-install-"));
    origin = join(dir, "origin");
    worktree = join(dir, "worktree");
    manifest(origin, { name: "app" });
    manifest(worktree, { name: "app", dependencies: { added: "file:./added" } });
    manifest(join(worktree, "added"), { name: "added", version: "1.0.0" });
    writeFileSync(join(worktree, ".npmrc"), `offline=true\naudit=false\nfund=false\ncache=${join(dir, "cache")}\n`);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("reuses an installed package unavailable offline and installs a new dependency alongside it", () => {
    const pkg = "palette-offline-fixture";
    const src = join(origin, "node_modules", pkg);
    const dest = join(worktree, "node_modules", pkg);
    manifest(src, { name: pkg, version: "1.0.0" });
    writeFileSync(join(src, "index.js"), "original");
    symlinkSync("index.js", join(src, "alias.js"));
    manifest(worktree, { name: "app", dependencies: { [pkg]: "1.0.0", added: "file:./added" } });

    runInstall(origin, worktree);

    expect(existsSync(join(worktree, "node_modules/added/package.json"))).toBe(true);
    expect(readFileSync(join(dest, "alias.js"), "utf8")).toBe("original");
    writeFileSync(join(dest, "alias.js"), "modified");
    expect(readFileSync(join(dest, "index.js"), "utf8")).toBe("modified");
    expect(readFileSync(join(src, "index.js"), "utf8")).toBe("original");
  });

  test("reuses package-local installs without root node_modules and preserves cross-package links", () => {
    const packages = ["apps/web", "packages/tools/cli"];
    manifest(worktree, { name: "app", workspaces: packages, dependencies: { added: "file:./added" } });
    for (const path of packages) {
      const name = path.split("/").pop()!;
      const fields = { name, version: "1.0.0", dependencies: { "palette-local-fixture": "1.0.0" } };
      manifest(join(origin, path), fields);
      manifest(join(worktree, path), fields);
      const pkg = join(origin, path, "node_modules/palette-local-fixture");
      manifest(pkg, { name: "palette-local-fixture", version: "1.0.0" });
      writeFileSync(join(origin, path, "value"), "original");
      writeFileSync(join(worktree, path, "value"), name);
    }
    symlinkSync("../../../../packages/tools/cli/value", join(origin, "apps/web/node_modules/palette-local-fixture/peer"));

    runInstall(origin, worktree);

    expect(readFileSync(join(worktree, "apps/web/node_modules/palette-local-fixture/peer"), "utf8")).toBe("cli");
    expect(existsSync(join(worktree, "packages/tools/cli/node_modules/palette-local-fixture/package.json"))).toBe(true);
    expect(existsSync(join(worktree, "node_modules/added/package.json"))).toBe(true);
  });

  test("skips removed packages and unsafe seeds without losing a sibling's install", () => {
    for (const name of ["removed", "linked", "kept"]) {
      const pkg = join(origin, "packages", name);
      manifest(pkg, { name });
      mkdirSync(join(pkg, "node_modules"));
      writeFileSync(join(pkg, "node_modules/.marker"), name);
      if (name !== "removed") manifest(join(worktree, "packages", name), { name });
    }
    symlinkSync(origin, join(origin, "packages/linked/node_modules/external"));

    runInstall(origin, worktree);

    expect(existsSync(join(worktree, "packages/removed"))).toBe(false);
    expect(existsSync(join(worktree, "packages/linked/node_modules"))).toBe(false);
    expect(readFileSync(join(worktree, "packages/kept/node_modules/.marker"), "utf8")).toBe("kept");
  });

  test("installs normally from a fresh clone", () => {
    runInstall(origin, worktree);
    expect(existsSync(join(worktree, "node_modules/added/package.json"))).toBe(true);
  });

  test("drops a non-relocatable seed and still installs", () => {
    const modules = join(origin, "node_modules");
    mkdirSync(modules);
    writeFileSync(join(modules, ".marker"), "source only");
    symlinkSync(origin, join(modules, "linked"));

    runInstall(origin, worktree);

    expect(existsSync(join(worktree, "node_modules/.marker"))).toBe(false);
    expect(existsSync(join(worktree, "node_modules/added/package.json"))).toBe(true);
    expect(existsSync(join(modules, ".marker"))).toBe(true);
  });
});
