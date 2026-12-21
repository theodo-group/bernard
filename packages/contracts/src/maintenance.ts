import { z } from 'zod'

const SOURCE =
  '{ts,tsx,mts,cts,js,jsx,mjs,cjs,vue,svelte,py,rb,go,rs,java,kt,cs,php,swift,scala,ex,exs,c,cc,cpp,h,hpp,sql}'

export const MaintenanceSchema = z
  .strictObject({
    audit: z.string().min(1).optional(),
    app: z
      .array(z.string().min(1))
      .min(1)
      .default([`**/*.${SOURCE}`]),
    tests: z
      .array(z.string().min(1))
      .min(1)
      .default([
        `**/*.{test,spec}.${SOURCE}`,
        `**/*_test.${SOURCE}`,
        '**/test_*.py',
        `**/{test,tests,__tests__}/**/*.${SOURCE}`,
      ]),
    exclude: z.array(z.string().min(1)).default([]),
  })
  .prefault({})
