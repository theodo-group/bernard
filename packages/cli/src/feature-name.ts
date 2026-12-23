import { FeatureName } from '@bernard/contracts/ids'

export async function generatedFeature(
  pipeline: string,
  { now, taken }: { now: () => Date; taken: (feature: FeatureName) => Promise<boolean> },
): Promise<FeatureName> {
  const base = `${pipeline}-${now().toISOString().slice(0, 10)}`
  for (let suffix = 1; ; suffix++) {
    const feature = FeatureName.parse(suffix === 1 ? base : `${base}-${suffix}`)
    if (!(await taken(feature))) {
      return feature
    }
  }
}
