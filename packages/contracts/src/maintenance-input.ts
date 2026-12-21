export interface MaintenanceInput {
  /**
   * The shell command that audits the production dependencies, run from the project's root. It exits `0` and prints a
   * JSON array of `{ package, severity, title, url, fix?, broughtBy? }`: `severity` is `info`, `low`, `moderate`, `high`
   * or `critical`, `fix` the upgrade that resolves the advisory, left out when there is none, and `broughtBy` the direct
   * dependencies that bring the package. Default: `pnpm audit` or `npm audit`, for each `pnpm-lock.yaml` and
   * `package-lock.json` of the repo.
   */
  audit?: string | undefined
  /** The globs of the app code. A file `tests` matches is not app code. Default: the source files of the usual languages. */
  app?: string[] | undefined
  /** The globs of the tests. Default: the source files named `*.test.*`, `*.spec.*`, `*_test.*` or `test_*.py`, or in a `test`, `tests` or `__tests__` folder. */
  tests?: string[] | undefined
  /** The globs the maintenance leaves alone, lockfiles included, such as generated or vendored code. Default: none. */
  exclude?: string[] | undefined
}
