import { isLessThan } from 'verkit'
import { FACTORY_VERSION } from '#cli/package.ts'
import type { Lock } from './factory-lock.ts'

export const INSTALLED_CHANGELOG = '.factory/node_modules/@theodo/bernard/CHANGELOG.md'

export function upgradeNotice(lock: Lock | undefined): string | undefined {
  if (lock === undefined || !isLessThan(lock.factoryVersion, FACTORY_VERSION)) {
    return undefined
  }
  return `bernard ${lock.factoryVersion} → ${FACTORY_VERSION}: read what changed after ${lock.factoryVersion} in ${INSTALLED_CHANGELOG}, and follow its upgrade steps in .factory/`
}
