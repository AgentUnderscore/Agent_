/** Programmatic focus target for the OpenCode pane heading. */
export const HARNESS_SETTINGS_HEADING_ID = 'harness-settings-heading'

/**
 * Move focus to the OpenCode pane heading once Settings has rendered it.
 * @primitive Shared focus helper for the OpenCode settings pane.
 */
export function focusHarnessPane(): void {
  let attempts = 0
  const attempt = (): void => {
    const heading = document.getElementById(HARNESS_SETTINGS_HEADING_ID)
    if (heading instanceof HTMLElement) {
      heading.focus({ preventScroll: true })
      return
    }
    attempts += 1
    if (attempts < 20) window.setTimeout(attempt, 0)
  }
  attempt()
}
