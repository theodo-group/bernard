import { ArrowDownToLine } from '@gravity-ui/icons'
import { Button, Dropdown } from '@heroui/react'
import { useTranslation } from 'react-i18next'
import { EXPORT_FORMATS, type ProjectFilters } from '#viewer/shared/project.ts'
import { interventionsExportUrl } from '#viewer/src/api.ts'

const LABELS = { csv: 'project.export.csv', html: 'project.export.html' } as const

export function ExportMenu({ filters, reading }: { filters: ProjectFilters; reading: () => string }) {
  const { t } = useTranslation()
  return (
    <Dropdown>
      <Button size="sm" variant="secondary">
        <ArrowDownToLine />
        {t('project.export.button')}
      </Button>
      <Dropdown.Popover>
        <Dropdown.Menu
          aria-label={t('project.export.label')}
          onAction={(key) => {
            const format = EXPORT_FORMATS.find((candidate) => candidate === key)
            if (format !== undefined) {
              window.location.assign(interventionsExportUrl(format, { filters, reading: reading() }))
            }
          }}
        >
          {EXPORT_FORMATS.map((format) => (
            <Dropdown.Item id={format} key={format} textValue={t(LABELS[format])}>
              {t(LABELS[format])}
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}
