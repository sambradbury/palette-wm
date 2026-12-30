import type { ProjectConfig, RepoConfig } from "./config.js";

export async function forEachRepo(
  repos: ProjectConfig["repos"],
  run: (name: string, repo: RepoConfig, serial: boolean) => Promise<void>
): Promise<void> {
  const jobs = Number(process.env.PALETTE_JOBS ?? 4);
  if (!Number.isSafeInteger(jobs) || jobs < 1) {
    throw new Error("PALETTE_JOBS must be a positive integer");
  }

  const entries = Object.entries(repos);
  const workers = Math.min(jobs, entries.length);
  const pending = entries.values();
  async function worker() {
    for (const [name, repo] of pending) {
      await run(name, repo, workers === 1);
    }
  }
  await Promise.all(Array.from({ length: workers }, worker));
}
