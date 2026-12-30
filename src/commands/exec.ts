import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { readConfig } from "../lib/config.js";
import { forEachRepo } from "../lib/parallel.js";
import { getProjectDir, detectProject } from "../lib/paths.js";

export async function execCommand([command, ...args]: string[]): Promise<void> {
  const projectName = detectProject();
  if (!projectName) {
    console.error("Not inside a palette project directory.");
    process.exit(1);
  }

  const config = readConfig(projectName);
  const projectDir = getProjectDir(projectName);
  if (Object.keys(config.repos).length === 0) {
    console.log("No repos in this project.");
    return;
  }

  await forEachRepo(config.repos, async (repoName, _, serial) => {
    const cwd = join(projectDir, repoName);
    if (!existsSync(cwd)) {
      console.log(`${repoName}: skipped (worktree missing)`);
      process.exitCode = 1;
      return;
    }

    const header = `\n${repoName}/`;
    if (serial) console.log(header);
    try {
      const child = spawn(command, args, {
        cwd,
        stdio: serial ? "inherit" : ["ignore", "pipe", "pipe"],
      });
      // Keep binary output intact and preserve stdout/stderr for callers.
      const output: [NodeJS.WritableStream, Buffer][] = [];
      child.stdout?.on("data", (chunk) => output.push([process.stdout, chunk]));
      child.stderr?.on("data", (chunk) => output.push([process.stderr, chunk]));
      const [code] = await once(child, "close");
      if (!serial) console.log(header);
      for (const [stream, chunk] of output) stream.write(chunk);
      if (code !== 0) process.exitCode = 1;
    } catch (error) {
      console.error(`${repoName}: ${(error as Error).message}`);
      process.exitCode = 1;
    }
  });
}
