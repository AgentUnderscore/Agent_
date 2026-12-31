import { spawn, type ChildProcess } from 'node:child_process'

/** Injectable platform hooks used to test process-tree termination. */
export interface ProcessTreeOptions {
  platform?: NodeJS.Platform
  spawn?: typeof spawn
  kill?: (pid: number, signal?: NodeJS.Signals | number) => boolean
  /** Delay before escalating POSIX SIGTERM to SIGKILL. */
  graceMs?: number
}

type TreeChild = Pick<ChildProcess, 'pid' | 'kill'>

function safeKill(child: TreeChild, signal?: NodeJS.Signals): void {
  try {
    child.kill(signal)
  } catch {
    // The process may already have exited; cleanup is best-effort.
  }
}

function killPosixTree(
  child: TreeChild,
  kill: (pid: number, signal?: NodeJS.Signals | number) => boolean,
  graceMs: number
): void {
  const pid = child.pid
  if (pid === undefined) {
    safeKill(child, 'SIGTERM')
    return
  }
  try {
    kill(-pid, 'SIGTERM')
  } catch {
    safeKill(child, 'SIGTERM')
    return
  }
  const timer = setTimeout(() => {
    try {
      kill(-pid, 'SIGKILL')
    } catch {
      safeKill(child, 'SIGKILL')
    }
  }, graceMs)
  timer.unref?.()
}

/**
 * When to use: a spawned harness process must be stopped together with its
 * children. Uses `taskkill /T /F` on Windows and the detached process group on
 * POSIX with a SIGKILL escalation timer.
 */
export function terminateProcessTree(child: TreeChild, options: ProcessTreeOptions = {}): void {
  const platform = options.platform ?? process.platform
  if (platform === 'win32') {
    if (child.pid === undefined) {
      safeKill(child)
      return
    }
    const spawnFn = options.spawn ?? spawn
    try {
      const killer = spawnFn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore'
      })
      if (killer && typeof killer.on === 'function') {
        killer.on('error', () => safeKill(child))
      }
    } catch {
      safeKill(child)
    }
    return
  }
  killPosixTree(child, options.kill ?? process.kill, options.graceMs ?? 500)
}
