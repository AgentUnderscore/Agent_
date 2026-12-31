import { HintText, Row, Stack } from '@/components/common'
import { Button } from '@/components/ui/button'

/**
 * Inline danger alert with one optional action button below it.
 * @primitive Shared room error alert with its retry action.
 */
export function RoomErrorAction({
  message,
  actionLabel,
  onAction,
  disabled = false
}: {
  message: string
  actionLabel: string
  onAction: () => void
  disabled?: boolean
}): React.JSX.Element {
  return (
    <Stack gap={2}>
      <div role="alert">
        <HintText tone="danger" className="p-0">
          {message}
        </HintText>
      </div>
      <Row wrap>
        <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={onAction}>
          {actionLabel}
        </Button>
      </Row>
    </Stack>
  )
}
