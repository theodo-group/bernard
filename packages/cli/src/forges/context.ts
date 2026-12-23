import type { FactoryConfig } from '@bernard/contracts/config'
import type { ForgeContext } from '@bernard/contracts/prompt/context'

export function forgeContext(forge: FactoryConfig['adapters']['forge']): ForgeContext {
  switch (forge.type) {
    case 'github':
      return { imageUrl: 'https://github.com/<owner>/<repo>/blob/<branch>/<file>?raw=true' }
    case 'gitlab':
      return { imageUrl: `https://${forge.host}/<group>/<project>/-/raw/<branch>/<file>` }
    case 'azure-devops':
      return { descriptionLimit: 4000 }
  }
}
