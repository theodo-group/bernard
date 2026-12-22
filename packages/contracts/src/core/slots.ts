import { deliverySlots } from '#contracts/core/slots/delivery.ts'
import type { CoreSlots } from '#contracts/core/slots/descriptions.ts'
import { maintenanceSlots } from '#contracts/core/slots/maintenance.ts'
import type { PromptContext } from '#contracts/prompt/context.ts'
import type { ResolvedSlots } from '#contracts/prompt/slots.ts'

export const coreSlots: CoreSlots = { ...deliverySlots, ...maintenanceSlots }

export type CoreContext = PromptContext<ResolvedSlots<CoreSlots>>
