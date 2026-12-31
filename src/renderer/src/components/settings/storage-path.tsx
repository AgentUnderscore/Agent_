/** When to use: showing a storage path or folder that must stay selectable and wrap instead of truncating. */
export function StoragePath({ children }: { children: string }): React.JSX.Element {
  return <span className="min-w-0 break-all select-text">{children}</span>
}
