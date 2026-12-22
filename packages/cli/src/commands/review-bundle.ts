import { spawnSync } from 'node:child_process'
import { REVIEW_BUNDLE_SCRIPT } from '#cli/package.ts'

export function runReviewBundle(args: string[]): number {
  const { status, error } = spawnSync(process.execPath, [REVIEW_BUNDLE_SCRIPT, ...args], { stdio: 'inherit' })
  if (error !== undefined) {
    throw error
  }
  return status ?? 1
}

// WARNING: review-bundle hands its arguments to the script as they are, before the command line is parsed, which would
// refuse the script's own options.
export function exitOnReviewBundle([command, ...args]: string[]): void {
  if (command === 'review-bundle' && !args.some((arg) => arg === '--help' || arg === '-h')) {
    process.exit(runReviewBundle(args))
  }
}
