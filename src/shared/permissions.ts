/** How a permission rule handles a matching action and resource. */
export type PermissionEffect = 'allow' | 'ask' | 'deny'

/** One ordered OpenCode permission rule; later matching rules override earlier ones. */
export interface PermissionRule {
  action: string
  resource: string
  effect: PermissionEffect
}
