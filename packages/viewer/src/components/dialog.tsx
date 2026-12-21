import { Modal } from '@heroui/react'
import type { ReactNode } from 'react'

export function Dialog(props: {
  open: boolean
  onClose: () => void
  heading: string
  children: ReactNode
  footer: ReactNode
}) {
  return (
    <Modal.Backdrop isOpen={props.open} onOpenChange={(open) => open || props.onClose()}>
      <Modal.Container>
        <Modal.Dialog className="sm:max-w-lg">
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{props.heading}</Modal.Heading>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-4 text-sm">{props.children}</Modal.Body>
          <Modal.Footer>{props.footer}</Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}
