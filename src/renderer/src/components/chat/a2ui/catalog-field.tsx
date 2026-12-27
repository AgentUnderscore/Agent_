import { FIELD_HINT_CLASS, FIELD_LABEL_CLASS } from './catalog-styles'

/**
 * When to use: show an A2UI field's optional label and description above the
 * control, with the catalog's shared label and hint tokens.
 */
export function FieldHeading({
  title,
  hint
}: {
  title?: unknown
  hint?: unknown
}): React.JSX.Element | null {
  const text = typeof title === 'string' && title ? title : undefined
  const description = typeof hint === 'string' && hint ? hint : undefined
  if (!text && !description) return null
  return (
    <>
      {text ? <p className={FIELD_LABEL_CLASS}>{text}</p> : null}
      {description ? <p className={FIELD_HINT_CLASS}>{description}</p> : null}
    </>
  )
}
