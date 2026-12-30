// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { label } from '../../../../shared/labels'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/stores/app-store'
import { SidebarNav } from './sidebar-nav'

const initialAppState = useAppStore.getState()

afterEach(() => {
  cleanup()
  useAppStore.setState(initialAppState, true)
})

function renderNav(): void {
  render(
    <TooltipProvider>
      <SidebarNav />
    </TooltipProvider>
  )
}

function logo(): HTMLImageElement {
  return screen.getByRole('img') as HTMLImageElement
}

describe('SidebarNav channel branding', () => {
  it('shows the DEV badge and title for dev builds', () => {
    useAppStore.setState({ appChannel: 'dev' })
    renderNav()

    expect(logo().getAttribute('alt')).toBe(`${label('app.name')} ${label('app.channel.dev')}`)
    expect(logo().getAttribute('title')).toBe(`${label('app.name')} ${label('app.channel.dev')}`)
    const badge = screen.getByText(label('app.channel.dev'))
    expect(badge.className).toContain('bg-channel-dev/15')
    expect(badge.className).toContain('text-channel-dev')
    expect(screen.queryByText(label('app.channel.beta'))).toBeNull()
  })

  it('shows the BETA badge and title for beta builds', () => {
    useAppStore.setState({ appChannel: 'beta' })
    renderNav()

    expect(logo().getAttribute('alt')).toBe(`${label('app.name')} ${label('app.channel.beta')}`)
    expect(logo().getAttribute('title')).toBe(`${label('app.name')} ${label('app.channel.beta')}`)
    const badge = screen.getByText(label('app.channel.beta'))
    expect(badge.className).toContain('bg-channel-beta/15')
    expect(badge.className).toContain('text-channel-beta')
    expect(screen.queryByText(label('app.channel.dev'))).toBeNull()
  })

  it('shows the plain app name and no badge on stable builds', () => {
    useAppStore.setState({ appChannel: 'stable' })
    renderNav()

    expect(logo().getAttribute('alt')).toBe(label('app.name'))
    expect(logo().getAttribute('title')).toBe(label('app.name'))
    expect(screen.queryByText(label('app.channel.dev'))).toBeNull()
    expect(screen.queryByText(label('app.channel.beta'))).toBeNull()
  })
})
