import { useTranslation } from 'react-i18next'
import { Bernard } from '#viewer/src/components/bernard.tsx'
import { Watch } from './peek.tsx'

/** Bernard in the place of a spinner: his eyes read along inside a line of text, and he works whole where a block loads. */
export function Loading({ size }: { size: 'line' | 'block' }) {
  const { t } = useTranslation()
  return size === 'line' ? (
    <Watch className="h-2.5 w-5" reading />
  ) : (
    <span className="inline-block self-start" role="status">
      <span className="sr-only">{t('common.loading')}</span>
      <Bernard className="size-20" mood="fired-up" working />
    </span>
  )
}
