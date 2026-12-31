import { z } from 'zod'

/** Minimum Claude Code CLI version this build of Agent_ supports (MCP/settings over stdin). */
export const CLAUDE_MIN_VERSION = '2.1.327'
/** Windows PowerShell install command shown when Claude Code is missing. */
export const CLAUDE_INSTALL_COMMAND = 'irm https://claude.ai/install.ps1 | iex'
/** macOS/Linux/WSL install command shown when Claude Code is missing. */
export const CLAUDE_INSTALL_COMMAND_UNIX = 'curl -fsSL https://claude.ai/install.sh | bash'
/** Documentation page linked when Claude Code is missing. */
export const CLAUDE_INSTALL_URL = 'https://docs.claude.com/en/docs/claude-code/setup'
/** Login command the user runs themselves; Agent_ never hosts Claude login. */
export const CLAUDE_LOGIN_COMMAND = 'claude auth login'

/** Validate a manual Claude Code executable path; an empty value clears it. */
export const setClaudePathInputSchema = z.object({
  path: z
    .string()
    .max(1024)
    .nullable()
    .transform((value) => {
      const trimmed = value?.trim() ?? ''
      return trimmed ? trimmed : null
    })
})
