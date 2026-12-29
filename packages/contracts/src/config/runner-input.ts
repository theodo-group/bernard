/** The Coder runner: each ticket runs in its own workspace. */
export interface CoderRunnerInput {
  type: 'coder'
  /**
   * The Coder template a ticket's workspace is created from. `bernard run` pushes it from the reference template and
   * `dockerfile` when it is missing, and on a local Coder whenever either changed (IDR runner).
   */
  template: string
  /** The repository the workspaces clone, as the template names it. */
  repo: string
  /**
   * The Dockerfile of the workspaces' image, from the project's root, such as `.factory/coder/Dockerfile`: it adds the
   * system packages the project's checks need, as root. `bernard run` pushes it beside the reference template's
   * other files, its only neighbours in the image's build context (IDR runner). Default: the reference template's,
   * `node:24-trixie` with `tmux`.
   */
  dockerfile?: string | undefined
  /**
   * Runs the workspaces on a Coder that `bernard run` starts in Docker on this machine, at http://localhost:7080,
   * and signs the Coder CLI in to. Bernard owns that Coder: it pushes the template when the reference template or
   * `dockerfile` changed, and updates an outdated workspace before its next step. Default: false, the Coder the CLI
   * is signed in to, which it only warns about.
   */
  local?: boolean | undefined
  /**
   * What keeps each step running in its workspace (IDR runner). `none` runs it attached to `bernard run`: a dropped
   * connection or a stopped run runs it again. `tmux` runs it detached in a `tmux` session that a resumed run rejoins:
   * the template's workspace image must ship `tmux`, or that workspace runs its steps attached, with a warning.
   * Default: `none`.
   */
  supervisor?: 'none' | 'tmux' | undefined
  /**
   * The most workspaces the runs of one person on this project hold at once, features' and tickets' together
   * (ADR-0083). A third of it, rounded down and at least one, is kept for tickets: a feature's workspace waits while the
   * features would hold more than the rest. A workspace that finds no free slot queues until one frees. A developer
   * sets it for their machine in `.factory/factory.local.ts`. At least 2. Default: 6.
   */
  maxWorkspaces?: number | undefined
}

/**
 * The local runner: every step runs on the developer's machine, with no isolation from it (IDR runner). The feature's
 * steps run in a git worktree on the feature's branch, and each ticket in one on its own branch, under the scratch
 * folder. The developer's checkout is left as it is.
 */
export interface LocalRunnerInput {
  type: 'local'
  /** How each worktree is made ready. A worktree only has the files its branch tracks. */
  worktree?: WorktreeInput | undefined
  /**
   * What keeps each step running in its worktree (IDR runner). `none` runs it attached to `bernard run`: a stopped run
   * runs it again. `tmux` runs it detached in a `tmux` session that a resumed run rejoins, so a laptop that sleeps or a
   * killed run loses no work. Without `tmux` on the machine, `bernard run` offers to install it, and refuses to
   * start otherwise, unless `--foreground`, which runs the steps attached. It keeps the run too (IDR runner): `none` starts it in a process of its own, on any OS, Windows
   * included; `tmux` in the `tmux` session `run-<feature>`. A developer sets it for their machine in
   * `.factory/factory.local.ts`. Default: `none`.
   */
  supervisor?: 'none' | 'tmux' | undefined
  /**
   * The most workspaces the runs of one person on this project hold at once, features' and tickets' together
   * (ADR-0083). A third of it, rounded down and at least one, is kept for tickets: a feature's workspace waits while the
   * features would hold more than the rest. A workspace that finds no free slot queues until one frees. A developer
   * sets it for their machine in `.factory/factory.local.ts`. At least 2. Default: 6.
   */
  maxWorkspaces?: number | undefined
}

/** What makes a new worktree ready, in order: the copies, then the setup. */
interface WorktreeInput {
  /**
   * Globs of the checkout's files that git ignores, from its root, copied into each new worktree: `.env`, local
   * settings. A tracked file is never copied: the worktree has its branch's. Default: none.
   */
  copy?: string[] | undefined
  /**
   * A shell command run in each worktree before its first step of a run: installs its dependencies, makes its
   * database. Run with the worktree as its working directory, and again by a resumed run that reuses it.
   */
  setup?: string | undefined
}
