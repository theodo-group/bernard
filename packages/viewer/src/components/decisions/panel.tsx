import { Drawer } from '@heroui/react'
import { SideDrawer } from '#viewer/src/components/side-drawer.tsx'
import type { PlacedDecision } from '#viewer/src/run/decisions.ts'
import { DecisionsTable } from './table.tsx'

export function DecisionsPanel(props: { decisions: PlacedDecision[]; open: boolean; onClose: () => void }) {
  return (
    <SideDrawer
      heading={<Drawer.Heading className="font-semibold text-lg tracking-tight">Décisions</Drawer.Heading>}
      onClose={props.onClose}
      open={props.open}
    >
      <DecisionsTable decisions={props.decisions} />
    </SideDrawer>
  )
}
