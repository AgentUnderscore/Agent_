/** When to use: map raw OpenCode events into the app's normalized event union. */
export { normalizeEvent } from './event'
/** When to use: convert raw inbox messages into delivered or pending chat messages. */
export { toDelivery, toPendingMessage } from './inbox'
/** When to use: map raw sessions, models, agents, approvals and transcript messages for the UI. */
export {
  toAgentOption,
  toApprovalPart,
  toChatTurns,
  toModelOption,
  toSessionSummary
} from './session'
export type { RawEvent, RawMessage } from './types'
