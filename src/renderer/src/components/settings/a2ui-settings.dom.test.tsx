// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BoxIcon } from 'lucide-react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label } from '../../../../shared/labels'
import { moduleRegistry } from '@/plugins/registry'
import type { ModuleDefinition } from '@/plugins/types'
import { useAppStore } from '@/stores/app-store'
import { A2uiSettings } from './a2ui-settings'
import { SettingsNav } from './settings-nav'

const module: ModuleDefinition = {
  id: 'a2ui',
  version: '1',
  icon: BoxIcon,
  nameKey: 'settings.tabs.a2ui',
  summaryKey: 'settings.a2ui.description',
  defaultEnabled: true
}
const initialState = useAppStore.getState()

beforeEach(() => {
  vi.spyOn(moduleRegistry, 'all').mockReturnValue([module])
  useAppStore.setState({
    a2uiChooser: true,
    a2uiChooserThreshold: 0.55,
    moduleOverrides: {},
    setModuleEnabled: vi.fn(async (id, enabled) => {
      useAppStore.setState({ moduleOverrides: { [id]: enabled } })
    }),
    setA2uiChooser: vi.fn(async (enabled) => {
      useAppStore.setState({ a2uiChooser: enabled })
    }),
    setA2uiChooserThreshold: vi.fn(async (threshold) => {
      useAppStore.setState({ a2uiChooserThreshold: threshold })
    })
  })
})

afterEach(() => {
  cleanup()
  useAppStore.setState(initialState, true)
  vi.restoreAllMocks()
})

function surfaces(): HTMLButtonElement {
  return screen.getByRole('switch', { name: label('settings.a2ui.surfacesLabel') })
}

function chooser(): HTMLButtonElement {
  return screen.getByRole('switch', { name: label('settings.a2ui.chooser') })
}

function threshold(): HTMLButtonElement {
  return screen.getByRole('combobox', { name: label('settings.a2ui.threshold') })
}

describe('A2UI settings', () => {
  it('places the selected nav item between MCP and Screening', () => {
    const select = vi.fn()
    render(<SettingsNav tab="a2ui" onSelect={select} />)
    const buttons = screen.getAllByRole('button')
    const index = buttons.findIndex((button) => button.textContent === label('settings.tabs.a2ui'))
    expect(buttons[index - 1].textContent).toBe(label('settings.tabs.mcp'))
    expect(buttons[index + 1].textContent).toBe(label('settings.tabs.screening'))
    expect(buttons[index].getAttribute('aria-current')).toBe('page')
    fireEvent.click(buttons[index])
    expect(select).toHaveBeenCalledWith('a2ui')
  })

  it('saves surfaces independently and describes controls with visible row text', async () => {
    render(<A2uiSettings />)
    expect(surfaces().getAttribute('aria-checked')).toBe('true')
    const description = surfaces().getAttribute('aria-describedby')!
    expect(document.getElementById(description)?.textContent).toContain(
      label('settings.a2ui.surfacesDetail')
    )
    fireEvent.click(surfaces())
    await waitFor(() => expect(surfaces().getAttribute('aria-checked')).toBe('false'))
    expect(useAppStore.getState().setModuleEnabled).toHaveBeenCalledWith('a2ui', false)
    expect(chooser().disabled).toBe(false)
    expect(threshold().disabled).toBe(false)
  })

  it('keeps the saved confidence visible when the chooser is off', async () => {
    render(<A2uiSettings />)
    fireEvent.click(chooser())
    await waitFor(() => expect(chooser().getAttribute('aria-checked')).toBe('false'))
    expect(useAppStore.getState().setA2uiChooser).toHaveBeenCalledWith(false)
    expect(threshold().disabled).toBe(true)
    expect(threshold().textContent).toContain(label('settings.a2ui.thresholdBalanced'))
    expect(useAppStore.getState().a2uiChooserThreshold).toBe(0.55)
    expect(surfaces().disabled).toBe(false)
  })

  it.each([
    ['thresholdLenient', 0.4],
    ['thresholdBalanced', 0.55],
    ['thresholdConfident', 0.7],
    ['thresholdStrict', 0.85]
  ] as const)('submits the exact numeric value for %s', async (key, numeric) => {
    useAppStore.setState({ a2uiChooserThreshold: numeric === 0.55 ? 0.4 : 0.55 })
    const user = userEvent.setup()
    render(<A2uiSettings />)
    threshold().focus()
    await user.keyboard('{ArrowDown}')
    const options = await screen.findAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual([
      label('settings.a2ui.thresholdLenient'),
      label('settings.a2ui.thresholdBalanced'),
      label('settings.a2ui.thresholdConfident'),
      label('settings.a2ui.thresholdStrict')
    ])
    await user.click(screen.getByRole('option', { name: label(`settings.a2ui.${key}`) }))
    await waitFor(() =>
      expect(useAppStore.getState().setA2uiChooserThreshold).toHaveBeenCalledWith(numeric)
    )
    expect(useAppStore.getState().a2uiChooserThreshold).toBe(numeric)
  })

  it('blocks all preferences and duplicate writes until persistence settles', async () => {
    let finish!: () => void
    const write = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        })
    )
    useAppStore.setState({ setA2uiChooser: write })
    render(<A2uiSettings />)
    fireEvent.click(chooser())
    expect(chooser().disabled).toBe(true)
    expect(surfaces().disabled).toBe(true)
    expect(threshold().disabled).toBe(true)
    expect(chooser().closest('[aria-busy]')?.getAttribute('aria-busy')).toBe('true')
    fireEvent.click(chooser())
    expect(write).toHaveBeenCalledTimes(1)
    await act(async () => {
      useAppStore.setState({ a2uiChooser: false })
      finish()
    })
    expect(surfaces().disabled).toBe(false)
  })

  it('reports swallowed failures without clearing the global error and allows retry', async () => {
    const globalError = 'Unrelated failure'
    useAppStore.setState({
      error: globalError,
      setModuleEnabled: vi.fn(async () => {})
    })
    render(<A2uiSettings />)
    fireEvent.click(surfaces())
    expect((await screen.findByRole('alert')).textContent).toContain(
      label('settings.a2ui.saveError')
    )
    expect(surfaces().getAttribute('aria-checked')).toBe('true')
    expect(useAppStore.getState().error).toBe(globalError)
    fireEvent.click(chooser())
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('reports an unexpected rejected write', async () => {
    useAppStore.setState({
      setA2uiChooser: vi.fn(async () => {
        throw new Error('Offline')
      })
    })
    render(<A2uiSettings />)
    fireEvent.click(chooser())
    expect((await screen.findByRole('alert')).textContent).toContain(
      label('settings.a2ui.saveError')
    )
    expect(chooser().getAttribute('aria-checked')).toBe('true')
  })

  it('omits only the surfaces switch when its module is missing', () => {
    vi.mocked(moduleRegistry.all).mockReturnValue([])
    render(<A2uiSettings />)
    expect(screen.queryByRole('switch', { name: label('settings.a2ui.surfacesLabel') })).toBeNull()
    expect(screen.getByText(label('modules.none'))).toBeTruthy()
    expect(chooser().disabled).toBe(false)
    expect(screen.getByText(label('settings.a2ui.guidanceDetail'))).toBeTruthy()
  })
})
