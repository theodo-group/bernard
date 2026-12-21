import { createContext, useContext } from 'react'
import type { Project } from '../../../shared/project.ts'

export const ProjectContext = createContext<Project | undefined>(undefined)

/** The project page's payload, read once by the page for all its tabs. */
export function useProject(): Project {
  const project = useContext(ProjectContext)
  if (project === undefined) {
    throw new Error('useProject is used outside the project page')
  }
  return project
}
