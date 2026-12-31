import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type {
  A2uiFeedRepository,
  BotRepository,
  ChatRepository,
  ProjectRepository,
  RoleRepository,
  SessionForkRepository,
  TeamRepository
} from './domain-ports'
import { importLegacyA2ui } from './imports/a2ui'
import { importLegacyBots } from './imports/bots'
import { importLegacyChats } from './imports/chats'
import { importLegacyForks } from './imports/forks'
import { importLegacyProjects } from './imports/projects'
import { importLegacyRoles } from './imports/roles'
import { importLegacyTeams } from './imports/teams'
import { SqliteA2uiFeedRepository } from './sqlite/a2ui'
import { SqliteBotRepository } from './sqlite/bots'
import { SqliteChatRepository } from './sqlite/chats'
import { SqliteForkRepository } from './sqlite/forks'
import { SqliteProjectRepository } from './sqlite/projects'
import { SqliteRoleRepository } from './sqlite/roles'
import { SqliteTeamRepository } from './sqlite/teams'

/**
 * When to use: per-domain repository-or-legacy selection after startup
 * imports; non-null means the marker exists and SQLite is authoritative,
 * null means the import failed this run so the legacy JSON store stays in use.
 */
export interface DomainStores {
  bots: BotRepository | null
  roles: RoleRepository | null
  teams: TeamRepository | null
  projects: ProjectRepository | null
  chats: ChatRepository | null
  forks: SessionForkRepository | null
  a2ui: A2uiFeedRepository | null
}

/**
 * When to use: `createServices` startup before any registry reads; runs every
 * one-time domain JSON import from `<storageRoot>` and returns the SQLite
 * repository for each domain whose marker was recorded, otherwise null so the
 * legacy JSON reader/writer stays authoritative for that domain this run.
 */
export function migrateLegacyDomains(
  db: DatabaseSync,
  storageRoot: string,
  now: () => number = Date.now
): DomainStores {
  const bots = importLegacyBots({ db, file: join(storageRoot, 'bots', 'bots.json'), now })
  const roles = importLegacyRoles({ db, file: join(storageRoot, 'roles.json'), now })
  const teams = importLegacyTeams({ db, file: join(storageRoot, 'teams.json'), now })
  const projects = importLegacyProjects({ db, file: join(storageRoot, 'projects.json'), now })
  const chats = importLegacyChats({ db, file: join(storageRoot, 'chats', 'chats.json'), now })
  const forks = importLegacyForks({ db, file: join(storageRoot, 'session-forks.json'), now })
  const a2ui = importLegacyA2ui({ db, file: join(storageRoot, 'a2ui.json'), now })
  return {
    bots: bots.authoritative ? new SqliteBotRepository(db) : null,
    roles: roles.authoritative ? new SqliteRoleRepository(db) : null,
    teams: teams.authoritative ? new SqliteTeamRepository(db) : null,
    projects: projects.authoritative ? new SqliteProjectRepository(db) : null,
    chats: chats.authoritative ? new SqliteChatRepository(db) : null,
    forks: forks.authoritative ? new SqliteForkRepository(db) : null,
    a2ui: a2ui.authoritative ? new SqliteA2uiFeedRepository(db) : null
  }
}
