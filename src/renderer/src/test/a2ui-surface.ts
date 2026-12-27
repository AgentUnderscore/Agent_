import { A2UI_CATALOG_ID } from '../../../shared/a2ui'

/**
 * When to use: build a minimal valid A2UI v1.0 message batch for a component
 * test, optionally with an initial data model at the root path.
 */
export function testSurface(
  components: Record<string, unknown>[],
  data?: Record<string, unknown>
): Record<string, unknown>[] {
  const messages: Record<string, unknown>[] = [
    { version: '1.0', createSurface: { surfaceId: 'test', catalogId: A2UI_CATALOG_ID } },
    { version: '1.0', updateComponents: { surfaceId: 'test', components } }
  ]
  if (data) {
    messages.push({
      version: '1.0',
      updateDataModel: { surfaceId: 'test', path: '/', value: data }
    })
  }
  return messages
}
