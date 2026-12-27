/** When to use: label text for an A2UI field wrapper. */
export const FIELD_LABEL_CLASS = 'text-xs font-medium text-foreground'

/** When to use: hint text under an A2UI field. */
export const FIELD_HINT_CLASS = 'text-xs leading-relaxed text-muted-foreground'

/** When to use: muted label text for stats and data headers. */
export const MUTED_LABEL_CLASS = 'text-xs font-medium text-muted-foreground'

/** When to use: a compact icon-and-label row inside an A2UI header. */
export const ROW_CENTER_CLASS = 'flex min-w-0 items-center gap-2'

/** When to use: a wrapping row of actions or labels that keeps a minimum width. */
export const ROW_WRAP_CLASS = 'flex min-w-0 flex-wrap items-center gap-2'

/** When to use: a growing column that holds one option's copy. */
export const GROW_STACK_CLASS = 'flex min-w-0 flex-1 flex-col gap-0.5'

/** When to use: an inline label wrapper inside a radio option. */
export const OPTION_TEXT_CLASS = 'flex min-w-0 flex-col'

/** When to use: bold title text on an option or checkbox row. */
export const OPTION_TITLE_CLASS = 'font-medium text-foreground'

/** When to use: the transcript card for one structured A2UI action. */
export const ACTION_CARD_CLASS =
  'flex min-w-0 flex-col gap-1.5 rounded-xl border border-border bg-muted/40 px-3 py-2.5 text-foreground'

/** When to use: the header row of one A2UI action card. */
export const ACTION_HEADER_CLASS = 'flex min-w-0 flex-wrap items-center gap-2'

/** When to use: the JSON context block inside an A2UI action card. */
export const ACTION_CONTEXT_CLASS =
  'block max-h-24 overflow-auto whitespace-pre-wrap break-words rounded-md bg-background/60 px-2 py-1 font-mono text-[11px] text-muted-foreground'

/** When to use: shared vertical stack skeletons for A2UI containers and fields. */
export const STACK_CLASS = {
  xs: 'flex min-w-0 flex-col gap-0.5',
  sm: 'flex min-w-0 flex-col gap-1',
  md: 'flex min-w-0 flex-col gap-1.5',
  lg: 'flex min-w-0 flex-col gap-2',
  xl: 'flex min-w-0 flex-col gap-3',
  xxl: 'flex min-w-0 flex-col gap-5'
} as const
