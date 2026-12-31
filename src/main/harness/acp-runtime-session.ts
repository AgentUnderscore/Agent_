import type { RuntimeSession } from '../../shared/harness/runtime'
import { closeSession, interruptTurn, sendInput } from './acp-session-lifecycle'
import { openAcpSessionState } from './acp-session-open'
import type { AcpSessionOptions, AcpSessionState } from './acp-session-state'
import { RuntimeSessionCommands } from './runtime-session-base'

/** Options for opening one ACP runtime session. */
export type { AcpSessionOptions } from './acp-session-state'

/**
 * When to use: a peer-room participant runs on an external ACP agent. Owns one
 * stdio agent connection and ACP session, streams normalized updates, routes
 * permission requests through the approval broker, scopes file requests to the
 * workspace, exposes host tools over the stdio MCP bridge, queues busy input
 * (ACP has no portable steer), cancels turns and resumes by native session id.
 */
export class AcpRuntimeSession
  extends RuntimeSessionCommands<AcpSessionState>
  implements RuntimeSession
{
  readonly id: string
  readonly nativeRef: string

  private constructor(state: AcpSessionState) {
    super(state, { sendInput, interrupt: interruptTurn })
    this.id = state.id
    this.nativeRef = state.nativeRef
  }

  /** Connect, initialize, open/resume the ACP session and apply requested settings. */
  static async open(options: AcpSessionOptions): Promise<AcpRuntimeSession> {
    return new AcpRuntimeSession(await openAcpSessionState(options))
  }

  /** Cancel pending requests, close the ACP session, process tree and MCP bridge. */
  close(): Promise<void> {
    return closeSession(this.state)
  }
}
