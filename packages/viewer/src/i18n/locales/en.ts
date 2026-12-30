import attempt from './en/attempt.json' with { type: 'json' }
import common from './en/common.json' with { type: 'json' }
import feature from './en/feature.json' with { type: 'json' }
import home from './en/home.json' with { type: 'json' }
import launch from './en/launch.json' with { type: 'json' }
import project from './en/project.json' with { type: 'json' }
import run from './en/run.json' with { type: 'json' }

export const en = { ...attempt, ...common, ...feature, ...home, ...launch, ...project, ...run }
