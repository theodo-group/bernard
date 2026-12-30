export interface DryRunInput {
  /**
   * The shell command the core's `dry-run` pipeline runs as its single step, in the feature's working copy, such as a
   * check of the accesses the project's steps need. It has an hour. It passes on exit `0`, and any other exit but a
   * crash parks the feature, with no second try. Default: a timer of 60 seconds, or of `DRY_RUN_SECONDS`, which
   * simulates a session.
   */
  command?: string | undefined
}
