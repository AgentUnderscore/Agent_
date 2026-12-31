import { create } from 'zustand'
import type {
  CreateProjectInput,
  RemoveProjectInput,
  UpdateProjectInput
} from '../../../shared/project-contracts'
import type { Project } from '../../../shared/project-types'
import { messageOf } from './store-utils'

interface ProjectState {
  projects: Project[]
  /** True while a list request is in flight. */
  listLoading: boolean
  /** Last list load failure, kept apart from mutation `error`. */
  listError: string | null
  /** Last create, update or remove failure. */
  error: string | null

  load(): Promise<void>
  create(input: CreateProjectInput): Promise<Project | undefined>
  update(input: UpdateProjectInput): Promise<Project | undefined>
  remove(id: string, options?: Omit<RemoveProjectInput, 'id'>): Promise<boolean>
  clearError(): void
}

type SetProjectState = (
  partial: Partial<ProjectState> | ((state: ProjectState) => Partial<ProjectState>)
) => void

let listRequest = 0
let mutationVersion = 0

/** Replace a project by id or append it, so a create merge keeps the new row. */
function mergeProject(projects: Project[], project: Project): Project[] {
  if (!projects.some((item) => item.id === project.id)) return [...projects, project]
  return projects.map((item) => (item.id === project.id ? project : item))
}

async function fetchProjects(set: SetProjectState, keep?: Project): Promise<void> {
  const request = ++listRequest
  const version = mutationVersion
  set({ listLoading: true, listError: null })
  try {
    const projects = await window.api.listProjects()
    if (request !== listRequest || version !== mutationVersion) return
    set({
      projects: keep ? mergeProject(projects, keep) : projects,
      listLoading: false,
      listError: null
    })
  } catch (error) {
    if (request !== listRequest || version !== mutationVersion) return
    set({ listLoading: false, listError: messageOf(error) })
  }
}

/**
 * Run one mutation as its own version generation: starting it and applying its
 * result both invalidate list loads that captured an older generation.
 */
async function mutateProject<T>(
  set: SetProjectState,
  get: () => ProjectState,
  request: () => Promise<T>,
  apply: (value: T, state: ProjectState) => Partial<ProjectState>
): Promise<T | undefined> {
  const hadPendingLoad = get().listLoading
  mutationVersion += 1
  set({ listLoading: false, error: null })
  try {
    const value = await request()
    mutationVersion += 1
    set((state) => ({
      ...apply(value, state),
      listLoading: false,
      error: null
    }))
    return value
  } catch (error) {
    set({ error: messageOf(error) })
    if (hadPendingLoad) void fetchProjects(set)
    return undefined
  }
}

/** Projects: a folder plus the roster and brief that run inside it. */
export const useProjectStore = create<ProjectState>()((set, get) => ({
  projects: [],
  listLoading: false,
  listError: null,
  error: null,

  load() {
    return fetchProjects(set)
  },

  async create(input) {
    const project = await mutateProject(
      set,
      get,
      () => window.api.createProject(input),
      (created, state) => ({ projects: mergeProject(state.projects, created) })
    )
    if (project) void fetchProjects(set, project)
    return project
  },

  update(input) {
    return mutateProject(
      set,
      get,
      () => window.api.updateProject(input),
      (project, state) => ({
        projects: state.projects.map((item) => (item.id === project.id ? project : item))
      })
    )
  },

  async remove(id, options) {
    const projects = await mutateProject(
      set,
      get,
      () => window.api.removeProject({ id, ...options }),
      (next) => ({ projects: next })
    )
    return projects !== undefined
  },

  clearError() {
    set({ error: null })
  }
}))
