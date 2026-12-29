/** When to use: render generative A2UI surfaces and their actions. */
export { A2uiRenderer, type A2uiRendererProps } from './a2ui-renderer'
/** When to use: show an A2UI render or action result inside a tool trace. */
export { A2uiToolView } from './a2ui-tool-view'
/** When to use: check whether the A2UI bridge is enabled for the current session. */
export { useA2uiEnabled } from './use-a2ui-enabled'
/** When to use: resolve the built-in A2UI component catalog for generated surfaces. */
export { appCatalog } from './catalog'
/** When to use: queue, format and submit A2UI actions from rendered surfaces. */
export {
  createA2uiActionQueue,
  formatA2uiAction,
  type A2uiActionQueue,
  type A2uiActionRequest,
  type A2uiActionSender
} from './a2ui-action-queue'
