import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { configExists, readConfig } from "../lib/config.js";
import { getMainRepoPath } from "../lib/git.js";
import { getProjectDir } from "../lib/paths.js";
import { addCommand } from "./add.js";
import { initCommand } from "./init.js";

export function copyCommand(source: string, destination: string): void {
  if ([source, destination].some(name => !name || basename(name) !== name || name === "." || name === "..")) {
    console.error("Expected project names, not paths.");
    process.exitCode = 1;
    return;
  }
  if (!configExists(source)) {
    console.error(`Project "${source}" not found.`);
    process.exitCode = 1;
    return;
  }
  if (existsSync(getProjectDir(destination))) {
    console.error(`Destination already exists: ${getProjectDir(destination)}`);
    process.exitCode = 1;
    return;
  }

  const config = readConfig(source);
  const repos = [];
  const seen = new Set<string>();
  for (const name of Object.keys(config.repos)) {
    const worktree = join(getProjectDir(source), name);
    try {
      const path = getMainRepoPath(worktree);
      // Git cannot check out the same branch twice when a repo has multiple aliases.
      const branch = seen.has(path) ? `${destination}-${name}` : destination;
      repos.push({ name, path, branch });
      seen.add(path);
    } catch {
      console.error(`Cannot locate the repository for source worktree ${worktree}`);
      process.exitCode = 1;
      return;
    }
  }

  initCommand(destination, { instructions: config.instructions, agentFile: config.agent_file });
  for (const { name, path, branch } of repos) {
    addCommand(destination, path, { name, branch });
  }
}
