import { Drawer } from '@heroui/react'
import type { ReactNode } from 'react'

export function SideDrawer(props: { open: boolean; onClose: () => void; heading: ReactNode; children: ReactNode }) {
  return (
    <Drawer.Backdrop isOpen={props.open} onOpenChange={(open) => open || props.onClose()} variant="transparent">
      <Drawer.Content placement="right">
        <Drawer.Dialog className="w-[min(52rem,94vw)] sm:w-[min(52rem,94vw)]">
          <Drawer.CloseTrigger />
          <Drawer.Header>{props.heading}</Drawer.Header>
          <Drawer.Body className="text-foreground">{props.children}</Drawer.Body>
        </Drawer.Dialog>
      </Drawer.Content>
    </Drawer.Backdrop>
  )
}
