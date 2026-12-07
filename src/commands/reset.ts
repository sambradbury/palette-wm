import { existsSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { readConfig } from "../lib/config.js";
import { resetWorktree } from "../lib/git.js";
import { detectProject, getProjectDir } from "../lib/paths.js";

export function resetCommand(options: { force?: boolean }): void {
  const name = detectProject();
  const dir = name && getProjectDir(name);
  const projectDir = dir && existsSync(dir) && realpathSync(dir);
  if (!name || !projectDir || !(process.cwd() + sep).startsWith(projectDir + sep)) {
    console.error("Not inside a palette project directory.");
    process.exitCode = 1;
    return;
  }

  for (const [repo, { branch }] of Object.entries(readConfig(name).repos)) {
    try {
      const worktree = join(projectDir, repo);
      if (existsSync(worktree) && !realpathSync(worktree).startsWith(projectDir + sep)) {
        throw new Error("Worktree is outside the project");
      }
      resetWorktree(worktree, branch, options.force);
      console.log(`${repo}: reset ${branch} to origin's default branch`);
    } catch (error) {
      console.error(`${repo}: ${(error as Error).message}`);
      process.exitCode = 1;
    }
  }
}
