import { existsSync } from "node:fs";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { readConfig } from "../lib/config.js";
import { getStatus } from "../lib/git.js";
import { forEachRepo } from "../lib/parallel.js";
import { getProjectDir, getPaletteHome } from "../lib/paths.js";

export async function statusCommand(projectName?: string): Promise<void> {
  if (projectName) {
    return printProjectStatus(projectName);
  }

  // Show status for all projects
  const paletteHome = getPaletteHome();
  if (!existsSync(paletteHome)) {
    console.log("No projects found.");
    return;
  }

  const projects = readdirSync(paletteHome, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .filter((name) => existsSync(join(paletteHome, name, ".palette.yaml")));

  for (const name of projects) {
    console.log(`\n${name}`);
    await printProjectStatus(name, "  ");
  }
}

async function printProjectStatus(projectName: string, indent = ""): Promise<void> {
  const config = readConfig(projectName);
  const projectDir = getProjectDir(projectName);

  if (Object.keys(config.repos).length === 0) {
    console.log(`${indent}(no repos)`);
    return;
  }

  await forEachRepo(config.repos, async (repoName, repoConfig) => {
    const worktreePath = join(projectDir, repoName);

    if (!existsSync(worktreePath)) {
      console.log(`${indent}${repoName.padEnd(24)} ✗ worktree missing (expected: ${worktreePath})`);
      return;
    }

    try {
      const status = await getStatus(worktreePath);
      const dirtyFlag = status.dirty ? " *" : "";
      const syncInfo =
        status.ahead > 0 || status.behind > 0
          ? ` ↑${status.ahead} ↓${status.behind}`
          : "";
      const tracked = repoConfig.branch;
      const current = status.branch;
      const branchDisplay = current === tracked ? current : `${current} (expected: ${tracked})`;

      console.log(`${indent}${repoName.padEnd(24)} ${branchDisplay}${dirtyFlag}${syncInfo}`);
    } catch {
      console.log(`${indent}${repoName.padEnd(24)} (error reading status)`);
    }
  });
}
