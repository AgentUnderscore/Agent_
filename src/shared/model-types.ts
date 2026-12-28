/** A provider/model pair used by sessions, prompts and diagnostics. */
export interface ModelRef {
  providerID: string
  id: string
  variant?: string
}
