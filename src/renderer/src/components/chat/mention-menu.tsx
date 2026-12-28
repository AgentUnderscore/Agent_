import { cn } from 'cn'
import { label } from '../../../../shared/labels'
import { MetaText } from '@/components/common'
import type { Completion } from './use-mentions'

/** Stable key for one completion row. */
function rowKey(item: Completion): string {
  if (item.kind === 'agent') return item.participant.handle
  if (item.kind === 'session') return item.session.key
  if (item.kind === 'agentCommand') return `agentCommand:${item.agent.id}`
  return `command:${item.command.name}`
}

/** What the row puts in the composer when picked. */
function rowText(item: Completion): string {
  if (item.kind === 'agent') return `@${item.participant.handle}`
  if (item.kind === 'session') return `#${item.session.handle}`
  if (item.kind === 'agentCommand') return `/agent ${item.agent.id}`
  return `/${item.command.name}`
}

/** The muted detail on the right of the row. */
function rowDetail(item: Completion): string {
  if (item.kind === 'agent') return item.participant.name
  if (item.kind === 'session') return item.session.project ?? 'Session'
  if (item.kind === 'agentCommand') return item.agent.name
  return item.command.summary
}

/**
 * The `@`/`#` completion listbox above the composer. Keyboard is the textarea's.
 * @affordance chat.mentions - Show @/# completions above the composer and pick one.
 */
export function MentionMenu({
  id,
  items,
  active,
  onPick
}: {
  id: string
  items: Completion[]
  active: number
  onPick: (item: Completion) => void
}): React.JSX.Element {
  return (
    <div
      id={id}
      role="listbox"
      aria-label={label('chat.mentions')}
      className="absolute bottom-full left-2 z-20 mb-2 max-h-52 w-72 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-md"
    >
      {items.map((item, index) => (
        <button
          key={rowKey(item)}
          id={`${id}-${index}`}
          type="button"
          role="option"
          aria-selected={index === active}
          className={cn(
            'flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm',
            index === active
              ? 'bg-muted text-foreground'
              : 'text-muted-foreground hover:bg-muted/60'
          )}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(item)}
        >
          <span className="shrink-0 truncate">{rowText(item)}</span>
          {item.kind === 'agentCommand' ? (
            <MetaText className="ms-auto truncate">{rowDetail(item)}</MetaText>
          ) : (
            <span className="ms-auto truncate text-xs text-muted-foreground">
              {rowDetail(item)}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}
