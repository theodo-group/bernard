import { featureLabel } from '#viewer/shared/labels.ts'
import type { FeatureRow } from '#viewer/shared/project.ts'

const featureLabelOf = ({ feature, trackerKey, title }: Pick<FeatureRow, 'feature' | 'trackerKey' | 'title'>) =>
  trackerKey === undefined ? feature : [trackerKey, title].filter((part) => part !== undefined).join(' ')

export function oldFeatureLabel({
  feature,
  title,
  trackerKey,
  past,
}: Pick<FeatureRow, 'feature' | 'title' | 'trackerKey' | 'past'>): { name: string; id: string | undefined } {
  return title === undefined ? featureLabel(feature, past?.slug) : { name: title, id: trackerKey ?? feature }
}

export function featureOptions(
  features: Pick<FeatureRow, 'feature' | 'trackerKey' | 'title'>[],
  selected: string | undefined,
): { feature: string; label: string }[] {
  const options = features.map((row) => ({ feature: row.feature, label: featureLabelOf(row) }))
  return selected === undefined || options.some(({ feature }) => feature === selected)
    ? options
    : [...options, { feature: selected, label: selected }]
}
