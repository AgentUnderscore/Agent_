import type { UpdateState } from '../../shared/update'

/**
 * When to use: the in-memory update snapshot owned by UpdateService. Keeps the
 * latest state and pushes each change to subscribed renderer listeners.
 */
export class UpdateSnapshot {
  private current: UpdateState
  private readonly listeners = new Set<(state: UpdateState) => void>()

  constructor(initial: UpdateState) {
    this.current = initial
  }

  /** A copy of the current snapshot so callers cannot mutate shared state. */
  state(): UpdateState {
    return { ...this.current }
  }

  /** Subscribe to state pushes; returns an unsubscribe callback. */
  onState(listener: (state: UpdateState) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Merge a partial state change and push the new snapshot to every listener. */
  patch(patch: Partial<UpdateState>): UpdateState {
    this.current = { ...this.current, ...patch }
    return this.emit()
  }

  /** Push the current snapshot without changing it. */
  emit(): UpdateState {
    const snapshot = this.state()
    for (const listener of this.listeners) listener(snapshot)
    return snapshot
  }
}
