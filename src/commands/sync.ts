import { join } from "node:path";
import { existsSync, readdirSync } from "node:fs";
import { readConfig } from "../lib/config.js";
import { pullWorktree } from "../lib/git.js";
import { forEachRepo } from "../lib/parallel.js";
import { getProjectDir, getPaletteHome } from "../lib/paths.js";

export async function syncCommand(projectName?: string): Promise<void> {
  if (projectName) {
    return syncProject(projectName);
  }

  const paletteHome = getPaletteHome();
  if (!existsSync(paletteHome)) {
    console.log("No projects found.");
    return;
  }

  const projects = readdirSync(paletteHome, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .filter((name) => existsSync(`${paletteHome}/${name}/.palette.yaml`));

  for (const name of projects) {
    console.log(`\nSyncing ${name}...`);
    await syncProject(name);
  }
}

async function syncProject(projectName: string): Promise<void> {
  const config = readConfig(projectName);
  const projectDir = getProjectDir(projectName);

  await forEachRepo(config.repos, async (repoName) => {
    const worktreePath = join(projectDir, repoName);

    if (!existsSync(worktreePath)) {
      console.log(`  ${repoName}: skipped (worktree missing)`);
      return;
    }

    try {
      await pullWorktree(worktreePath);
      console.log(`  ${repoName}: pulling... done`);
    } catch (err) {
      console.log(`  ${repoName}: pulling... failed\n    ${(err as Error).message}`);
    }
  });
}
