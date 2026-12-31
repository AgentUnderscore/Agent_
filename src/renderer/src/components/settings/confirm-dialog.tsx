import { Button } from '@/components/ui/button'
import { HintText } from '@/components/common'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'

const SCROLL_DIALOG_CLASS = 'flex max-h-[calc(100vh-2rem)] flex-col gap-0 overflow-hidden p-0'
const SCROLL_HEADER_CLASS = 'shrink-0 px-4 pt-4 pb-2'
const SCROLL_BODY_CLASS = 'min-h-0 flex-1 overflow-y-auto px-4 py-3'
const SCROLL_ERROR_CLASS = 'shrink-0 px-4 py-2'
const SCROLL_FOOTER_CLASS = 'mx-0 mb-0 shrink-0 rounded-none border-t bg-muted px-4 py-3'

/** Confirm a destructive or discard action without leaving the current panel.  * @primitive Shared yes/no confirmation dialog.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = false,
  pending = false,
  confirmDisabled = false,
  error = null,
  scrollable = false,
  children,
  onConfirm,
  onOpenChange
}: {
  open: boolean
  title: string
  description: string
  confirmLabel: string
  cancelLabel: string
  destructive?: boolean
  /** While a confirm request is in flight neither button can submit again. */
  pending?: boolean
  /**
   * A precondition is still being checked, or failed: the confirm action is
   * blocked while Cancel stays available so the dialog can still be left.
   */
  confirmDisabled?: boolean
  /** A named failure shown inside the dialog; it stays open on failure. */
  error?: string | null
  /** Bounds the dialog to the viewport; header and footer stay fixed while children scroll. */
  scrollable?: boolean
  /** Extra choices rendered above the actions. */
  children?: React.ReactNode
  onConfirm: () => void
  onOpenChange: (open: boolean) => void
}): React.JSX.Element {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className={scrollable ? SCROLL_DIALOG_CLASS : undefined}
      >
        <DialogHeader className={scrollable ? SCROLL_HEADER_CLASS : undefined}>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {scrollable && children !== undefined ? (
          <div data-slot="confirm-body" className={SCROLL_BODY_CLASS}>
            {children}
          </div>
        ) : (
          children
        )}
        {error ? (
          <div role="alert" className={scrollable ? SCROLL_ERROR_CLASS : undefined}>
            <HintText tone="danger" className="p-0">
              {error}
            </HintText>
          </div>
        ) : null}
        <DialogFooter className={scrollable ? SCROLL_FOOTER_CLASS : undefined}>
          <Button variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'default'}
            disabled={pending || confirmDisabled}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
