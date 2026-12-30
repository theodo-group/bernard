import attempt from './fr/attempt.json' with { type: 'json' }
import common from './fr/common.json' with { type: 'json' }
import feature from './fr/feature.json' with { type: 'json' }
import home from './fr/home.json' with { type: 'json' }
import launch from './fr/launch.json' with { type: 'json' }
import project from './fr/project.json' with { type: 'json' }
import run from './fr/run.json' with { type: 'json' }

export const fr = { ...attempt, ...common, ...feature, ...home, ...launch, ...project, ...run }
