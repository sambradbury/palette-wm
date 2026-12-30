# palette

> Manage multi-repo projects using git worktrees — switch contexts instantly, no stashing, no branch juggling.

## The problem

When you're working across multiple projects that share some of the same repos, context-switching is painful. Checking out a different branch means stashing work or committing early. Opening a different set of repos in your editor means manually reconfiguring workspaces. The more projects you juggle, the worse it gets.

## How palette solves it

Each project gets its own directory containing **git worktrees** — real, fully-functional checkouts of each repo on their own branch, all coexisting at the same time. No stashing, no branch collisions, no symlink hacks.

```
~/palette/
  api-redesign/
    backend/          ← worktree of ~/code/backend on feature/api-v2
    frontend/         ← worktree of ~/code/frontend on feature/api-v2
    api-redesign.code-workspace
    .palette.yaml
    AGENTS.md         ← auto-generated agent instructions

  bug-fix-sprint/
    backend/          ← worktree of ~/code/backend on fix/auth-regression
    infra/            ← worktree of ~/code/infra on main
    bug-fix-sprint.code-workspace
    .palette.yaml
    AGENTS.md
```

Both projects are live simultaneously. `backend` is checked out at two different branches at once — each project has its own isolated copy. Switch projects by opening a different directory.

Because each project is just a directory, every tool works natively:

- **Cursor / VS Code** — open the generated `.code-workspace` file
- **Claude Code** — `cd ~/palette/api-redesign && claude`
- **OpenCode / any terminal tool** — same, just `cd` in
- **Finder / file explorer** — browse repos as normal directories

### AI agent support

Every palette project directory includes an auto-generated agent instructions file (defaults to `AGENTS.md`) that tells AI coding agents (Claude Code, Cursor, OpenCode, etc.) what the directory contains, which repos and branches are present, and how to use palette commands. This file is regenerated automatically whenever the project changes (adding/removing repos, saving branch state, etc.).

You can customize the generated file with your own instructions and choose the filename:

```bash
# Global instructions included in every project's agent file
palette config set agent-instructions "Always use TypeScript strict mode"

# Per-project instructions set at creation time
palette init api-redesign --instructions "This project targets the v2 API migration"

# Change the filename globally (default: AGENTS.md)
palette config set agent-file CLAUDE.md

# Override per-project at creation time
palette init api-redesign --agent-file CLAUDE.md
```

Per-project instructions and agent file settings are stored in `.palette.yaml` and included when exporting templates, so teammates get the same agent context.

## Install

```bash
npm install -g palette-wm
```

Or with Bun:

```bash
bun install -g palette-wm
```

**Requirements:** git 2.5+ (for worktree support), Node 18+ or Bun.

## Usage

### Create a project

```bash
palette init api-redesign

# With custom agent instructions
palette init api-redesign --instructions "This project targets the v2 API migration"

# With a custom agent file name (default: AGENTS.md)
palette init api-redesign --agent-file CLAUDE.md
```

### Add repos to a project

```bash
# Defaults to a branch named after the project (creates it if it doesn't exist)
palette add api-redesign ~/code/backend

# Specify a custom branch
palette add api-redesign ~/code/frontend --branch feature/api-v2

# Override the name used inside the project directory
palette add api-redesign ~/code/some-long-repo-name --name infra
```

The repo must have an `origin` remote configured. palette stores the remote URL in the project config so the project can be exported and recreated elsewhere.

### Copy a project's repo set

```bash
pal copy palettea paletteb
```

Creates `paletteb` with the same repo names and project-specific agent settings
as `palettea`. It adds fresh worktrees from the existing local repos, so no
`base-dir` is required. Branch selection and setup are the same as `palette add`:
each repo uses branch `paletteb`, starting from the remote default branch if
there is no `origin/paletteb`. If a repo appears more than once, additional
worktrees use `paletteb-<repo-alias>`.

This copies the repo set, not the source worktrees' edits or feature branches.
An existing destination is never overwritten. If adding a repo fails, the new
project retains the repos already added.

### Open a project

```bash
# Auto-detects cursor, code, or zed
palette open api-redesign

# Specify your editor
palette open api-redesign --editor cursor
palette open api-redesign --editor code
```

### Parallel commands

`pal reset`, `pal sync`, `pal status`, `pal save`, and commands like `pal git fetch`
run in up to four repos at a time within each project. Set `PALETTE_JOBS` to a
positive integer to change the limit. Operations within a single repo still run
in order.

Parallel commands like `pal git status` buffer each repo's output until it
finishes and do not share terminal input. Use `PALETTE_JOBS=1 pal git add -p`
for interactive commands or to stream output one repo at a time.

### Check status across all repos

```bash
# One project
palette status api-redesign

# All projects
palette status
```

Output shows branch, dirty state, and ahead/behind:

```
  backend                  feature/api-v2 *  ↑2 ↓0
  frontend                 feature/api-v2
```

### Sync (pull) all repos

```bash
palette sync api-redesign   # one project
palette sync                # all projects
```

### Reset the current project's branches

Run `pal reset` from the project directory or any of its worktrees. In each repo,
it checks out the branch named in `.palette.yaml` and moves it to the latest
commit on `origin`'s default branch (for example, `main` or `master`).
This removes local-only commits from the configured branch. A different branch
you had checked out stays unchanged, and nothing is pushed.

By default, dirty worktrees are skipped. Use `pal reset -f` or `pal reset --force`
to discard staged and unstaged changes across the project. Untracked files in
the way of the checkout can be overwritten; unrelated untracked files are kept.
Missing worktrees and other errors still produce a non-zero exit status without
preventing the remaining repos from being processed.

### Save current branch state to config

When you've switched branches inside a project and want the config to reflect that:

```bash
palette save api-redesign
```

### Remove a repo from a project

```bash
palette remove api-redesign frontend

# If there are uncommitted changes
palette remove api-redesign frontend --force
```

### Delete a project

Removes all worktrees and the project directory. The original repos are untouched.

```bash
palette delete api-redesign
palette delete api-redesign --force  # ignore uncommitted changes
```

### List all projects

```bash
palette list
```

### Run commands across all repos

From inside any palette project directory, any unrecognized command is executed in every repo:

```bash
cd ~/palette/api-redesign

palette git status
palette git commit -m "chore: update deps"
palette npm install
palette bun test
```

Output is grouped by repo:

```
backend/
<git status output>

frontend/
<git status output>
```

If a command fails in any repo, palette continues running it in the remaining repos and exits with a non-zero status.

---

## Sharing projects

### Export a project as a portable template

Generates a `.palette.yaml` template with git remote URLs instead of local paths, so anyone can recreate the project on their own machine:

```bash
palette export api-redesign
# writes ./api-redesign.palette.yaml

palette export api-redesign ~/shared/api-redesign.palette.yaml
```

The exported file looks like:

```yaml
name: api-redesign
repos:
  backend:
    origin: https://github.com/org/backend.git
    branch: feature/api-v2
  frontend:
    origin: https://github.com/org/frontend.git
    branch: feature/api-v2
```

### Create a project from a template

Recreates a project from an exported (or hand-written) template file. Repos are cloned into your configured `base-dir` (required — set it with `palette config set base-dir <path>` or pass `--base-dir` for a one-off override). If a repo with a matching remote URL already exists in `base-dir`, it's reused instead of re-cloned.

```bash
palette from api-redesign.palette.yaml

# Override the project name
palette from api-redesign.palette.yaml --name my-api-work

# Override base directory for this run only
palette from api-redesign.palette.yaml --base-dir ~/code
```

---

## Configuration

### Global settings

```bash
# Set the default directory where repos are looked up or cloned when using `palette from`
# Also creates a symlink at <base-dir>/palette pointing to the palette data folder
palette config set base-dir ~/code

# Copy files matching a pattern into each new worktree (run multiple times to add more)
# Applies to `palette add`, `palette copy`, and `palette from`
palette config set copy .env
palette config set copy .env.local

# Remove a copy pattern
palette config unset copy .env.local

# Automatically run the package manager install after creating a worktree
# Detects: bun (bun.lock or bun.lockb) > pnpm (pnpm-lock.yaml) > yarn (yarn.lock) > npm
palette config set install true

# Set global agent instructions included in every project's agent file
palette config set agent-instructions "Always use TypeScript strict mode"
palette config unset agent-instructions

# Change the agent instructions filename (default: AGENTS.md)
palette config set agent-file CLAUDE.md
palette config unset agent-file

# View current settings
palette config
```

Settings are stored at `~/palette/.settings.yaml`.

Copy patterns are matched against files in the **top-level** of the origin repo directory. Glob-style wildcards are supported (e.g. `.env*`, `*.local`). Files are only copied if they don't already exist in the worktree.

With `install` enabled, `palette add`, `palette copy`, and `palette from` reuse installed dependencies when both checkouts use the same root package manager. Palette copies `node_modules` at the root and in nested directories with a `package.json` in the new worktree, without overwriting existing installs. A missing or non-relocatable dependency tree is skipped independently of the others. The package manager then runs once at the worktree root to reconcile dependencies for the branch.

### Project config

Each project has a `.palette.yaml` inside its directory:

```yaml
name: api-redesign
repos:
  backend:
    origin: /Users/you/code/backend
    branch: feature/api-v2
  frontend:
    origin: /Users/you/code/frontend
    branch: feature/api-v2
```

You can edit this file directly if needed — palette reads it on every command.

### Custom home directory

By default palette stores projects in `~/palette`. Override with an environment variable:

```bash
export PALETTE_HOME=~/projects
```

---

## How worktrees work

Git worktrees let you check out multiple branches of the same repo simultaneously into different directories. They share the same `.git` object store, so they're space-efficient and all branches/commits are visible from any worktree. The only constraint: two worktrees can't check out the *same* branch at the same time — different projects on different branches work fine.

When you run `palette add`, it runs `git worktree add` under the hood. When you run `palette remove` or `palette delete`, it runs `git worktree remove`, which cleanly deregisters the worktree from git's tracking.

## Editor workspace files

Every project directory contains a `<name>.code-workspace` file that lists all repos as workspace folders. This is regenerated automatically whenever you add or remove a repo. Open it in Cursor or VS Code to get a multi-root workspace with exactly the repos for that project — no manual configuration.
