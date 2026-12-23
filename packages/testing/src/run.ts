import type { FeatureRun } from '@bernard/orchestrator/feature/feature-run'
import type { FeatureSnapshot } from '@bernard/orchestrator/status/status'

export async function reached(
  run: Pick<FeatureRun, 'snapshot'>,
  matches: (snapshot: FeatureSnapshot) => boolean,
): Promise<FeatureSnapshot> {
  for (let tries = 0; tries < 5000; tries += 1) {
    const { snapshot } = run
    if (matches(snapshot)) {
      return snapshot
    }
    await new Promise((resolve) => setTimeout(resolve, 1))
  }
  throw new Error('the run never got there')
}
