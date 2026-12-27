import { Sparkles } from 'lucide-react'
import type { A2uiRenderInput } from '../../../../../shared/a2ui'
import { label } from '../../../../../shared/labels'
import { A2uiRenderer } from './a2ui-renderer'
import { ROW_CENTER_CLASS } from './catalog-styles'

/**
 * When to use: render one validated A2UI render call from an agent's reply as
 * a live surface. Invalid, partial or disabled calls fall back to the generic
 * tool trace in the caller.
 * @primitive A2UI render-call card inside an agent reply.
 */
export function A2uiToolView({
  input,
  sessionID
}: {
  input: A2uiRenderInput
  sessionID?: string
}): React.JSX.Element | null {
  const title = input.title ?? label('chat.a2ui.label')
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-3 text-foreground shadow-sm sm:p-4"
    >
      <header className={ROW_CENTER_CLASS}>
        <Sparkles aria-hidden="true" className="size-4 shrink-0 text-primary" />
        <h3 className="min-w-0 truncate text-sm font-semibold text-foreground">{title}</h3>
      </header>
      <A2uiRenderer messages={input.messages} sessionID={sessionID} />
    </section>
  )
}
