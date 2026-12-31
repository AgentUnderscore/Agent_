/** The runtime exports of the ESM-only Agent Client Protocol SDK. */
export type AcpSdk = typeof import('@agentclientprotocol/sdk')

/**
 * When to use: an ACP transport is being opened. Loads the ESM Agent Client
 * Protocol SDK lazily so the main bundle stays compatible with Electron's
 * module format and tests can run without eagerly importing the SDK.
 */
export async function loadAcpSdk(): Promise<AcpSdk> {
  return import('@agentclientprotocol/sdk')
}
