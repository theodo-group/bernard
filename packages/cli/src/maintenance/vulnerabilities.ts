import type { FoundAdvisory } from './advisory.ts'

export type Vulnerabilities = { toFix: FoundAdvisory[]; withoutFix: FoundAdvisory[] }

const isSevere = ({ severity }: FoundAdvisory) => severity === 'critical' || severity === 'high'

/**
 * The advisories worth a ticket: every critical and high one, with the moderate ones of the same dependency, which its
 * upgrade resolves too. With no critical or high one, the moderate ones of a single dependency, the simplest to upgrade.
 */
export function vulnerabilitiesOf(advisories: FoundAdvisory[]): Vulnerabilities {
  const dependencies = [
    ...Map.groupBy(
      advisories.filter((advisory) => isSevere(advisory) || advisory.severity === 'moderate'),
      (advisory) => `${advisory.lockfile} ${advisory.package}`,
    ).values(),
  ]
  const severe = dependencies.filter((found) => found.some(isSevere))
  const chosen = severe.length > 0 ? severe : simplest(dependencies)
  return {
    toFix: chosen.flat().filter(({ fix }) => fix !== undefined),
    withoutFix: (severe.length > 0 ? severe : dependencies).flat().filter(({ fix }) => fix === undefined),
  }
}

function simplest(dependencies: FoundAdvisory[][]): FoundAdvisory[][] {
  const isIndirect = (found: FoundAdvisory[]) =>
    Number(!found.some((advisory) => advisory.broughtBy.includes(advisory.package)))
  return dependencies
    .filter((found) => found.every(({ fix }) => fix !== undefined))
    .toSorted((a, b) => isIndirect(a) - isIndirect(b) || a.length - b.length)
    .slice(0, 1)
}
