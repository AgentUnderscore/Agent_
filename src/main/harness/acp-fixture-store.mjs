// In-memory and optional on-disk store for the offline ACP fixture agent.
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const stateFile = process.env.ACP_FIXTURE_STATE || ''
const sessions = new Map()

function loadState() {
  if (!stateFile || !existsSync(stateFile)) return
  try {
    const parsed = JSON.parse(readFileSync(stateFile, 'utf8'))
    if (parsed && typeof parsed === 'object' && parsed.sessions) {
      for (const [id, session] of Object.entries(parsed.sessions)) sessions.set(id, session)
    }
  } catch {
    // A missing or corrupt fixture state behaves like a fresh process.
  }
}

/** Persist the known fixture sessions when ACP_FIXTURE_STATE is configured. */
export function saveState() {
  if (!stateFile) return
  try {
    mkdirSync(dirname(stateFile), { recursive: true })
    writeFileSync(
      stateFile,
      JSON.stringify({ sessions: Object.fromEntries(sessions) }, null, 2),
      'utf8'
    )
  } catch {
    // State persistence is best-effort in the fixture.
  }
}

/** Build the advertised session modes payload. */
export function modesFor(session) {
  return {
    currentModeId: session.mode || 'default',
    availableModes: [
      { id: 'default', name: 'Default', description: 'Ask before edits and commands.' },
      { id: 'plan', name: 'Plan', description: 'Plan before acting.' }
    ]
  }
}

/** Build the advertised standard config options payload. */
export function configOptionsFor(session) {
  return [
    {
      id: 'model',
      name: 'Model',
      category: 'model',
      type: 'select',
      currentValue: session.model || 'model-a',
      options: [
        { value: 'model-a', name: 'Model A', description: 'Fixture model A' },
        { value: 'model-b', name: 'Model B', description: 'Fixture model B' }
      ]
    },
    {
      id: 'thought_level',
      name: 'Thinking Level',
      category: 'thought_level',
      type: 'select',
      currentValue: session.thought || 'medium',
      options: [
        { value: 'low', name: 'Low' },
        { value: 'medium', name: 'Medium' },
        { value: 'high', name: 'High' }
      ]
    },
    {
      id: 'mode',
      name: 'Mode',
      category: 'mode',
      type: 'select',
      currentValue: session.mode || 'default',
      options: [
        { value: 'default', name: 'Default' },
        { value: 'plan', name: 'Plan' }
      ]
    }
  ]
}

/** Build the legacy models payload for clients that do not read config options. */
export function legacyModelsFor(session) {
  return {
    currentModelId: session.model || 'model-a',
    availableModels: [
      { modelId: 'model-a', name: 'Model A', description: 'Fixture model A' },
      { modelId: 'model-b', name: 'Model B', description: 'Fixture model B' }
    ]
  }
}

/** Build the common new/load/resume session payload. */
export function sessionPayload(session) {
  return {
    sessionId: session.sessionId,
    modes: modesFor(session),
    configOptions: configOptionsFor(session),
    models: legacyModelsFor(session)
  }
}

/** Create and persist a fresh fixture session for a workspace path. */
export function createSession(cwd) {
  const session = {
    sessionId: randomUUID(),
    cwd,
    title: 'Fixture session',
    model: 'model-a',
    thought: 'medium',
    mode: 'default',
    codeword: null,
    cancelled: false,
    updatedAt: Date.now()
  }
  sessions.set(session.sessionId, session)
  saveState()
  return session
}

/** Fetch a fixture session by id or throw when it does not exist. */
export function getSession(sessionId) {
  const session = sessions.get(sessionId)
  if (!session) throw new Error('Session not found: ' + sessionId)
  return session
}

/** Find a fixture session by id without throwing. */
export function findSession(sessionId) {
  return sessions.get(sessionId)
}

/** List all known fixture sessions. */
export function allSessions() {
  return [...sessions.values()]
}

loadState()
