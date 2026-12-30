import { GENERATED_NOTICE, type GeneratedFile } from '@bernard/render/harness'
import { FACTORY_VERSION, REPOSITORY } from '#cli/package.ts'
import { INSTALLED_CHANGELOG } from './upgrade.ts'

export const README_FILE = 'README.md'

export function overlayReadme(): GeneratedFile {
  const atVersion = `${REPOSITORY}/blob/v${FACTORY_VERSION}`
  return {
    path: `.factory/${README_FILE}`,
    content: `${GENERATED_NOTICE}

# Bernard the taktician

This folder adapts [Bernard](${atVersion}/README.md), an agentic factory, to this project.

- **Set up your first config**: [Getting started](${atVersion}/docs/getting-started.md)
- **Change the config**: [The overlay](${atVersion}/docs/overlay.md)
- **Upgrade Bernard**: [Update the factory](${atVersion}/docs/getting-started.md#update-the-factory)
- **See what is new, and what to change after an upgrade**: [the changelog](${atVersion}/CHANGELOG.md), installed in \`${INSTALLED_CHANGELOG}\`
- **Read the guides on your machine**: \`.factory/node_modules/.bin/bernard view\`, then http://localhost:4321/docs/
`,
  }
}
