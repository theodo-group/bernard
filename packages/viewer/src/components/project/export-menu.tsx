import { ArrowDownToLine } from '@gravity-ui/icons'
import { Button, Dropdown } from '@heroui/react'
import { EXPORT_FORMATS, type ProjectFilters } from '#viewer/shared/project.ts'
import { interventionsExportUrl } from '#viewer/src/api.ts'

const LABELS = { csv: 'Interventions, CSV', html: 'Interventions, HTML page' } as const

export function ExportMenu({ filters, reading }: { filters: ProjectFilters; reading: () => string }) {
  return (
    <Dropdown>
      <Button size="sm" variant="secondary">
        <ArrowDownToLine />
        Export
      </Button>
      <Dropdown.Popover>
        <Dropdown.Menu
          aria-label="Export the human interventions"
          onAction={(key) => {
            const format = EXPORT_FORMATS.find((candidate) => candidate === key)
            if (format !== undefined) {
              window.location.assign(interventionsExportUrl(format, { filters, reading: reading() }))
            }
          }}
        >
          {EXPORT_FORMATS.map((format) => (
            <Dropdown.Item id={format} key={format} textValue={LABELS[format]}>
              {LABELS[format]}
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}
