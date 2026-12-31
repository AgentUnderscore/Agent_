// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CreateProjectInput } from '../../../shared/project-contracts'
import type { Project } from '../../../shared/project-types'
import { useProjectStore } from './project-store'

interface Api {
  listProjects: ReturnType<typeof vi.fn>
  createProject: ReturnType<typeof vi.fn>
  updateProject: ReturnType<typeof vi.fn>
  removeProject: ReturnType<typeof vi.fn>
}

function project(id: string, patch: Partial<Project> = {}): Project {
  return {
    id,
    name: `Project ${id}`,
    folder: `/repo/${id}`,
    brief: '',
    participants: [],
    createdAt: 1,
    updatedAt: 1,
    ...patch
  }
}

function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

function flush(): Promise<void> {
  return new Promise((done) => setTimeout(done, 0))
}

function ids(): string[] {
  return useProjectStore.getState().projects.map((item) => item.id)
}

let api: Api

beforeEach(() => {
  api = {
    listProjects: vi.fn(async () => [] as Project[]),
    createProject: vi.fn(),
    updateProject: vi.fn(),
    removeProject: vi.fn()
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  useProjectStore.setState({ projects: [], listLoading: false, listError: null, error: null })
})

describe('project store list and mutation races', () => {
  it('refreshes the full list after creating during an initial load, keeping the new project', async () => {
    const initial = deferred<Project[]>()
    api.listProjects.mockReturnValueOnce(initial.promise)
    const loading = useProjectStore.getState().load()
    expect(useProjectStore.getState().listLoading).toBe(true)

    const old = project('old', { folder: '/repo/old' })
    const fresh = project('fresh', { folder: '/repo/fresh' })
    const input: CreateProjectInput = { name: 'Fresh', folder: '/repo/fresh' }
    api.createProject.mockResolvedValueOnce(fresh)
    api.listProjects.mockResolvedValueOnce([old])

    const created = await useProjectStore.getState().create(input)
    expect(created?.id).toBe('fresh')
    await flush()
    expect(api.listProjects).toHaveBeenCalledTimes(2)
    expect(ids()).toEqual(['old', 'fresh'])
    expect(useProjectStore.getState().listLoading).toBe(false)

    initial.resolve([])
    await loading
    expect(ids()).toEqual(['old', 'fresh'])
    expect(useProjectStore.getState().listLoading).toBe(false)
  })

  it('preserves a previous list error when creation fails without a load in flight', async () => {
    api.listProjects.mockRejectedValueOnce(new Error('offline'))
    await useProjectStore.getState().load()
    expect(useProjectStore.getState().listError).toContain('offline')

    api.createProject.mockRejectedValueOnce(new Error('disk full'))
    const created = await useProjectStore.getState().create({
      name: 'Broken',
      folder: '/repo/broken'
    })
    expect(created).toBeUndefined()
    expect(useProjectStore.getState().error).toContain('disk full')
    expect(useProjectStore.getState().listError).toContain('offline')
    expect(useProjectStore.getState().listLoading).toBe(false)
    expect(ids()).toEqual([])
  })

  it('clears a previous list error after a successful create refreshes the list', async () => {
    api.listProjects.mockRejectedValueOnce(new Error('offline'))
    await useProjectStore.getState().load()
    expect(useProjectStore.getState().listError).toContain('offline')

    const fresh = project('fresh', { folder: '/repo/fresh' })
    api.createProject.mockResolvedValueOnce(fresh)
    api.listProjects.mockResolvedValueOnce([fresh])
    const created = await useProjectStore.getState().create({
      name: 'Fresh',
      folder: '/repo/fresh'
    })
    expect(created?.id).toBe('fresh')
    await flush()
    expect(useProjectStore.getState().listError).toBeNull()
    expect(useProjectStore.getState().listLoading).toBe(false)
    expect(ids()).toEqual(['fresh'])
  })

  it('reloads the full list when creation fails during an initial load', async () => {
    const initial = deferred<Project[]>()
    api.listProjects.mockReturnValueOnce(initial.promise)
    const loading = useProjectStore.getState().load()
    expect(useProjectStore.getState().listLoading).toBe(true)

    const old = project('old', { folder: '/repo/old' })
    api.listProjects.mockResolvedValueOnce([old])
    api.createProject.mockRejectedValueOnce(new Error('disk full'))

    const created = await useProjectStore.getState().create({
      name: 'Broken',
      folder: '/repo/broken'
    })
    expect(created).toBeUndefined()
    expect(useProjectStore.getState().error).toContain('disk full')
    await flush()
    expect(api.listProjects).toHaveBeenCalledTimes(2)
    expect(ids()).toEqual(['old'])
    expect(useProjectStore.getState().listError).toBeNull()

    initial.resolve([])
    await loading
    expect(ids()).toEqual(['old'])
    expect(useProjectStore.getState().listLoading).toBe(false)
  })

  it('merges the new project when the list resolves while the create is still pending', async () => {
    const created = deferred<Project>()
    api.createProject.mockReturnValueOnce(created.promise)
    const input: CreateProjectInput = { name: 'Fresh', folder: '/repo/fresh' }
    const creating = useProjectStore.getState().create(input)

    const during = deferred<Project[]>()
    api.listProjects.mockReturnValueOnce(during.promise)
    const staleLoad = useProjectStore.getState().load()

    const old = project('old', { folder: '/repo/old' })
    const fresh = project('fresh', { folder: '/repo/fresh' })
    api.listProjects.mockResolvedValueOnce([old])
    during.resolve([old])
    created.resolve(fresh)
    await Promise.all([creating, staleLoad])
    await flush()
    expect(ids()).toEqual(['old', 'fresh'])
    expect(useProjectStore.getState().listLoading).toBe(false)
  })

  it('never publishes a list response that resolves just before the create settles', async () => {
    const created = deferred<Project>()
    api.createProject.mockReturnValueOnce(created.promise)
    const input: CreateProjectInput = { name: 'Fresh', folder: '/repo/fresh' }
    const creating = useProjectStore.getState().create(input)

    const during = deferred<Project[]>()
    api.listProjects.mockReturnValueOnce(during.promise)
    const staleLoad = useProjectStore.getState().load()

    const old = project('old', { folder: '/repo/old' })
    const fresh = project('fresh', { folder: '/repo/fresh' })
    api.listProjects.mockResolvedValueOnce([old])
    const snapshots: string[][] = []
    const unsubscribe = useProjectStore.subscribe((state) => {
      snapshots.push(state.projects.map((item) => item.id))
    })

    created.resolve(fresh)
    during.resolve([])
    await Promise.all([creating, staleLoad])
    await flush()
    unsubscribe()

    expect(ids()).toEqual(['old', 'fresh'])
    expect(useProjectStore.getState().listLoading).toBe(false)
    const firstFresh = snapshots.findIndex((snapshot) => snapshot.includes('fresh'))
    expect(firstFresh).toBeGreaterThanOrEqual(0)
    expect(snapshots.slice(firstFresh).every((snapshot) => snapshot.includes('fresh'))).toBe(true)
  })
})
