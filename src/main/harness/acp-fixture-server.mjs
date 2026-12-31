// Offline ACP agent fixture used by the ACP adapter and room tests.
// It speaks stable ACP v1 over stdio via the official SDK and persists minimal
// session memory in the file named by ACP_FIXTURE_STATE, when set.
import { Readable, Writable } from 'node:stream'
import { agent, methods, ndJsonStream } from '@agentclientprotocol/sdk'
import { reportPromptError, runPrompt } from './acp-fixture-scenarios.mjs'
import {
  allSessions,
  configOptionsFor,
  createSession,
  findSession,
  getSession,
  saveState,
  sessionPayload
} from './acp-fixture-store.mjs'

const app = agent({ name: 'acp-fixture' })
const resumeFails = process.env.ACP_FIXTURE_RESUME_FAILS === '1'
const loadOnly = process.env.ACP_FIXTURE_LOAD_ONLY === '1'

app.onRequest(methods.agent.initialize, () => ({
  protocolVersion: 1,
  agentCapabilities: {
    loadSession: true,
    promptCapabilities: { image: true, audio: false, embeddedContext: true },
    sessionCapabilities: {
      load: {},
      ...(loadOnly ? {} : { resume: {} }),
      close: {},
      list: {}
    }
  },
  agentInfo: { name: 'Fixture ACP Agent', version: '1.2.3' },
  authMethods: []
}))

app.onRequest(methods.agent.session.new, ({ params }) => {
  const session = createSession(params.cwd)
  session.mcpServers = params.mcpServers || []
  return sessionPayload(session)
})

function restoreSession(params) {
  const session = getSession(params.sessionId)
  session.cwd = params.cwd
  if (params.mcpServers) session.mcpServers = params.mcpServers
  saveState()
  return sessionPayload(session)
}

app.onRequest(methods.agent.session.load, ({ params }) => restoreSession(params))
app.onRequest(methods.agent.session.resume, ({ params }) => {
  if (resumeFails) throw new Error('Fixture resume unavailable')
  return restoreSession(params)
})

app.onRequest(methods.agent.session.list, ({ params }) => ({
  sessions: allSessions()
    .filter((session) => !params?.cwd || session.cwd === params.cwd)
    .map((session) => ({
      sessionId: session.sessionId,
      cwd: session.cwd,
      title: session.title,
      updatedAt: new Date(session.updatedAt).toISOString()
    }))
}))

app.onRequest(methods.agent.session.close, ({ params }) => {
  getSession(params.sessionId)
  return {}
})

app.onRequest(methods.agent.session.setMode, ({ params }) => {
  const session = getSession(params.sessionId)
  session.mode = params.modeId
  saveState()
  return {}
})

app.onRequest(methods.agent.session.setConfigOption, ({ params }) => {
  const session = getSession(params.sessionId)
  if (params.configId === 'model') session.model = params.value
  if (params.configId === 'thought_level') session.thought = params.value
  if (params.configId === 'mode') session.mode = params.value
  saveState()
  return { configOptions: configOptionsFor(session) }
})

app.onRequest(methods.agent.session.prompt, async (ctx) => {
  const session = getSession(ctx.params.sessionId)
  const promptText = (ctx.params.prompt || [])
    .map((block) => (block.type === 'text' ? block.text : ''))
    .filter(Boolean)
    .join('\n')
  try {
    return await runPrompt(ctx, session, promptText)
  } catch (error) {
    return reportPromptError(ctx, session, error)
  }
})

app.onNotification(methods.agent.session.cancel, ({ params }) => {
  const session = findSession(params.sessionId)
  if (session) session.cancelled = true
})

const stream = ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin))
app.connect(stream)
