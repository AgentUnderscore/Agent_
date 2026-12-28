/**
 * When to use: BrowserBridge and generated guidance — the client-MCP server name
 * for the app's embedded browser tools. Deliberately not `browser`: OpenCode's
 * own browser namespace owns that name and drops colliding tool names.
 */
export const BROWSER_TOOLSET = 'app_browser'

/** When to use: generated guidance — the Code Mode path for one embedded-browser tool. */
export function browserToolPath(tool: string): string {
  return `${BROWSER_TOOLSET}.${tool}`
}
