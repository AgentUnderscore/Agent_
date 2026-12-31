import type { A2uiActionRecord, A2uiSurfaceRecord } from '../../shared/a2ui-channel'
import type { SessionFork } from '../../shared/fork-types'
import type { Project } from '../../shared/project-types'
import { buildDefaultRoles } from '../../shared/roles'
import type { Team } from '../../shared/team-types'
import type { AgentRole, Bot } from '../../shared/types'
import type {
  A2uiFeedRepository,
  A2uiFeedSnapshot,
  BotRepository,
  ProjectRepository,
  RoleRepository,
  SessionForkRepository,
  TeamRepository
} from './domain-ports'
import { readForks } from './fork-file'
import { JsonStore } from './json-store'

/** Legacy file-backed bot store; keeps the existing `bots.json` array shape. */
export class JsonBotRepository implements BotRepository {
  private readonly store: JsonStore<Bot[]>

  constructor(file: string) {
    this.store = new JsonStore(file, () => [])
  }

  async list(): Promise<Bot[]> {
    return this.store.read()
  }

  async save(bot: Bot): Promise<void> {
    const bots = await this.store.read()
    const index = bots.findIndex((item) => item.id === bot.id)
    if (index === -1) {
      await this.store.write([...bots, bot])
      return
    }
    const next = [...bots]
    next[index] = bot
    await this.store.write(next)
  }
}

/** Legacy file-backed role library; missing or corrupt files fall back to builtins. */
export class JsonRoleRepository implements RoleRepository {
  private readonly store: JsonStore<AgentRole[]>

  constructor(file: string) {
    this.store = new JsonStore(file, () => buildDefaultRoles())
  }

  async list(): Promise<AgentRole[]> {
    return this.store.read()
  }

  async save(role: AgentRole): Promise<void> {
    const roles = await this.store.read()
    const index = roles.findIndex((item) => item.id === role.id)
    if (index === -1) {
      await this.store.write([...roles, role])
      return
    }
    const next = [...roles]
    next[index] = role
    await this.store.write(next)
  }

  async remove(id: string): Promise<void> {
    const roles = await this.store.read()
    await this.store.write(roles.filter((role) => role.id !== id))
  }
}

/** Legacy file-backed team store; keeps the existing `teams.json` array shape. */
export class JsonTeamRepository implements TeamRepository {
  private readonly store: JsonStore<Team[]>

  constructor(file: string) {
    this.store = new JsonStore(file, () => [])
  }

  async list(): Promise<Team[]> {
    return this.store.read()
  }

  async save(team: Team): Promise<void> {
    const teams = await this.store.read()
    const index = teams.findIndex((item) => item.id === team.id)
    if (index === -1) {
      await this.store.write([...teams, team])
      return
    }
    const next = [...teams]
    next[index] = team
    await this.store.write(next)
  }

  async remove(id: string): Promise<void> {
    const teams = await this.store.read()
    await this.store.write(teams.filter((team) => team.id !== id))
  }
}

/** Legacy file-backed project store; keeps the existing `projects.json` array shape. */
export class JsonProjectRepository implements ProjectRepository {
  private readonly store: JsonStore<Project[]>

  constructor(file: string) {
    this.store = new JsonStore(file, () => [])
  }

  async list(): Promise<Project[]> {
    return this.store.read()
  }

  async save(project: Project): Promise<void> {
    const projects = await this.store.read()
    const index = projects.findIndex((item) => item.id === project.id)
    if (index === -1) {
      await this.store.write([...projects, project])
      return
    }
    const next = [...projects]
    next[index] = project
    await this.store.write(next)
  }

  async remove(id: string): Promise<void> {
    const projects = await this.store.read()
    await this.store.write(projects.filter((project) => project.id !== id))
  }
}

interface ForkFile {
  version: 1
  forks: SessionFork[]
}

/** Legacy file-backed fork-link store; keeps filtering hand-edited invalid rows. */
export class JsonForkRepository implements SessionForkRepository {
  private readonly store: JsonStore<ForkFile>

  constructor(file: string) {
    this.store = new JsonStore(file, () => ({ version: 1, forks: [] }))
  }

  async list(): Promise<SessionFork[]> {
    return readForks(await this.store.read())
  }

  async record(fork: SessionFork): Promise<void> {
    const forks = readForks(await this.store.read())
    await this.store.write({
      version: 1,
      forks: [...forks.filter((row) => row.forkID !== fork.forkID), fork]
    })
  }

  async forget(forkID: string): Promise<void> {
    const forks = readForks(await this.store.read())
    await this.store.write({ version: 1, forks: forks.filter((row) => row.forkID !== forkID) })
  }
}

interface A2uiFeedFile {
  version: 1
  surfaces: A2uiSurfaceRecord[]
  actions: A2uiActionRecord[]
}

/** Legacy file-backed A2UI feed; keeps the existing `a2ui.json` file shape. */
export class JsonA2uiFeedRepository implements A2uiFeedRepository {
  private readonly store: JsonStore<A2uiFeedFile>

  constructor(file: string) {
    this.store = new JsonStore(file, () => ({ version: 1, surfaces: [], actions: [] }))
  }

  async load(): Promise<A2uiFeedSnapshot> {
    const data = await this.store.read()
    return {
      surfaces: Array.isArray(data?.surfaces) ? data.surfaces : [],
      actions: Array.isArray(data?.actions) ? data.actions : []
    }
  }

  async save(feed: A2uiFeedSnapshot): Promise<void> {
    await this.store.write({
      version: 1,
      surfaces: feed.surfaces,
      actions: feed.actions
    })
  }
}
