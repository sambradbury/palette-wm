import { join } from "node:path";
import { existsSync } from "node:fs";
import { readConfig, writeConfig } from "../lib/config.js";
import { generateAgentsFile } from "../lib/agents.js";
import { currentBranch } from "../lib/git.js";
import { forEachRepo } from "../lib/parallel.js";
import { getProjectDir } from "../lib/paths.js";

export async function saveCommand(projectName: string): Promise<void> {
  const config = readConfig(projectName);
  const projectDir = getProjectDir(projectName);
  let changed = false;

  await forEachRepo(config.repos, async (repoName, repoConfig) => {
    const worktreePath = join(projectDir, repoName);

    if (!existsSync(worktreePath)) {
      console.log(`  ${repoName}: skipped (worktree missing)`);
      return;
    }

    try {
      const branch = await currentBranch(worktreePath);
      if (branch !== repoConfig.branch) {
        console.log(`  ${repoName}: ${repoConfig.branch} → ${branch}`);
        config.repos[repoName].branch = branch;
        changed = true;
      } else {
        console.log(`  ${repoName}: ${branch} (unchanged)`);
      }
    } catch {
      console.log(`  ${repoName}: could not read branch`);
    }
  });

  if (changed) {
    writeConfig(config);
    generateAgentsFile(config);
    console.log(`\nSaved branch state to .palette.yaml`);
  } else {
    console.log(`\nNo changes to save.`);
  }
}
