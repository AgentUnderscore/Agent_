import { PreviewCard as PreviewCardPrimitive } from '@base-ui/react/preview-card'
import { cn } from 'cn'

/**
 * When to use: preview supplemental read-only information on hover or focus.
 * @primitive Nonmodal preview behavior shared without tooltip semantics or theme inversion.
 */
function HoverCard(props: PreviewCardPrimitive.Root.Props): React.JSX.Element {
  return <PreviewCardPrimitive.Root data-slot="hover-card" {...props} />
}

/** When to use: anchor a supplemental preview to an existing control. */
function HoverCardTrigger(props: PreviewCardPrimitive.Trigger.Props): React.JSX.Element {
  return <PreviewCardPrimitive.Trigger data-slot="hover-card-trigger" {...props} />
}

/** When to use: position a wrapping, scrollable preview within the available viewport. */
function HoverCardContent({
  className,
  side = 'bottom',
  align = 'end',
  sideOffset = 8,
  alignOffset = 0,
  collisionPadding = 8,
  ...props
}: PreviewCardPrimitive.Popup.Props &
  Pick<
    PreviewCardPrimitive.Positioner.Props,
    'align' | 'alignOffset' | 'side' | 'sideOffset' | 'collisionPadding'
  >): React.JSX.Element {
  return (
    <PreviewCardPrimitive.Portal>
      <PreviewCardPrimitive.Positioner
        side={side}
        align={align}
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        collisionPadding={collisionPadding}
        className="z-50"
      >
        <PreviewCardPrimitive.Popup
          data-slot="hover-card-content"
          className={cn(
            'z-50 w-80 max-w-[calc(100vw-1rem)] max-h-(--available-height) overflow-y-auto rounded-lg border border-border/60 bg-popover p-4 text-sm text-popover-foreground shadow-lg outline-none',
            className
          )}
          {...props}
        />
      </PreviewCardPrimitive.Positioner>
    </PreviewCardPrimitive.Portal>
  )
}

export { HoverCard, HoverCardTrigger, HoverCardContent }
