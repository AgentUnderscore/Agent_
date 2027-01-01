/**
 * When to use: an approval follow-up text is mapped to approved only for an
 * explicit approval keyword; every other response is treated as denied.
 */
export function isApprovalResponse(text: string): boolean {
  return /^(approve|approved|allow|yes|ok|true)$/i.test(text.trim())
}
