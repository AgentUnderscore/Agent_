// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EMPTY_BROWSER_STATE,
  type BrowserAction,
  type BrowserControl,
  type BrowserState,
  type BrowserStateUpdate
} from '../../../../shared/browser'
import { label } from '../../../../shared/labels'
import { useAppStore } from '@/stores/app-store'
import { BrowserPane } from './browser-pane'

const initialState = useAppStore.getState()

function sessionState(sessionID: string, patch: Partial<BrowserState> = {}): BrowserState {
  return { ...EMPTY_BROWSER_STATE, url: `https://${sessionID}.test/`, ...patch }
}

function deferred(): { promise: Promise<BrowserState>; resolve: (state: BrowserState) => void } {
  let resolve: (state: BrowserState) => void = () => undefined
  const promise = new Promise<BrowserState>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

let listeners: Array<(update: BrowserStateUpdate) => void> = []

const api = {
  browserState: vi.fn(async (sessionID: string) => sessionState(sessionID)),
  browserNavigate: vi.fn(async (input: { sessionID: string; url: string }) =>
    sessionState(input.sessionID, { url: input.url })
  ),
  browserCommand: vi.fn(async (input: { sessionID: string; action: BrowserAction }) =>
    sessionState(input.sessionID)
  ),
  browserSetBounds: vi.fn(async () => undefined),
  browserSetControl: vi.fn(async (input: { sessionID: string; control: BrowserControl }) =>
    sessionState(input.sessionID, { control: input.control })
  ),
  browserReplyHuman: vi.fn(async () => true),
  onBrowserState: vi.fn((listener: (update: BrowserStateUpdate) => void) => {
    listeners.push(listener)
    return () => {
      listeners = listeners.filter((entry) => entry !== listener)
    }
  })
}

function push(update: BrowserStateUpdate): void {
  act(() => {
    listeners.forEach((listener) => listener(update))
  })
}

function addressInput(): HTMLInputElement {
  return screen.getByRole('textbox', { name: label('browser.address') })
}

function button(
  nameKey: 'browser.back' | 'browser.takeOver' | 'browser.handBack'
): HTMLButtonElement {
  return screen.getByRole('button', { name: label(nameKey) }) as HTMLButtonElement
}

beforeEach(() => {
  Object.assign(window, { api })
  api.browserState.mockImplementation(async (sessionID: string) => sessionState(sessionID))
  api.browserNavigate.mockImplementation(async (input: { sessionID: string; url: string }) =>
    sessionState(input.sessionID, { url: input.url })
  )
  api.browserSetControl.mockImplementation(
    async (input: { sessionID: string; control: BrowserControl }) =>
      sessionState(input.sessionID, { control: input.control })
  )
  listeners = []
  useAppStore.setState({ activeSessionID: 'alpha' })
})

afterEach(() => {
  cleanup()
  useAppStore.setState(initialState, true)
  vi.clearAllMocks()
})

describe('BrowserPane', () => {
  it('loads the active session browser and ignores pushes for other sessions', async () => {
    render(<BrowserPane />)
    await waitFor(() => expect(api.browserState).toHaveBeenCalledWith('alpha'))
    await waitFor(() => expect(addressInput().value).toBe('https://alpha.test/'))
    await waitFor(() =>
      expect(api.browserSetBounds).toHaveBeenCalledWith(
        expect.objectContaining({ sessionID: 'alpha' })
      )
    )
    push({ sessionID: 'beta', state: sessionState('beta') })
    expect(addressInput().value).toBe('https://alpha.test/')
    push({ sessionID: 'alpha', state: sessionState('alpha', { url: 'https://alpha.test/next' }) })
    expect(addressInput().value).toBe('https://alpha.test/next')
  })

  it('switches session scope and hides the previous native view', async () => {
    render(<BrowserPane />)
    await waitFor(() => expect(addressInput().value).toBe('https://alpha.test/'))
    act(() => useAppStore.setState({ activeSessionID: 'beta' }))
    await waitFor(() => expect(api.browserState).toHaveBeenCalledWith('beta'))
    await waitFor(() => expect(addressInput().value).toBe('https://beta.test/'))
    expect(api.browserSetBounds).toHaveBeenCalledWith({ sessionID: 'alpha', bounds: null })
  })

  it('locks the toolbar while the agent drives and hands control over explicitly', async () => {
    api.browserState.mockImplementation(async (sessionID: string) =>
      sessionState(sessionID, { canGoBack: true })
    )
    api.browserSetControl.mockImplementation(
      async (input: { sessionID: string; control: BrowserControl }) =>
        sessionState(input.sessionID, { control: input.control, canGoBack: true })
    )
    render(<BrowserPane />)
    await waitFor(() => expect(addressInput().disabled).toBe(true))
    expect(button('browser.back').disabled).toBe(true)
    expect(screen.queryByText(label('browser.takenOver'))).toBeNull()

    fireEvent.click(button('browser.takeOver'))
    await waitFor(() =>
      expect(api.browserSetControl).toHaveBeenCalledWith({ sessionID: 'alpha', control: 'user' })
    )
    await waitFor(() => expect(addressInput().disabled).toBe(false))
    expect(button('browser.back').disabled).toBe(false)
    expect(screen.getByText(label('browser.takenOver'))).toBeTruthy()

    fireEvent.click(button('browser.handBack'))
    await waitFor(() =>
      expect(api.browserSetControl).toHaveBeenCalledWith({ sessionID: 'alpha', control: 'agent' })
    )
    await waitFor(() => expect(screen.queryByText(label('browser.takenOver'))).toBeNull())
    expect(addressInput().disabled).toBe(true)
  })

  it('ignores a late navigation result from the previous session', async () => {
    const navigate = deferred()
    api.browserState.mockImplementation(async (sessionID: string) =>
      sessionState(sessionID, { control: 'user' })
    )
    api.browserNavigate.mockReturnValueOnce(navigate.promise)
    render(<BrowserPane />)
    await waitFor(() => expect(addressInput().value).toBe('https://alpha.test/'))
    fireEvent.change(addressInput(), { target: { value: 'https://alpha.test/slow' } })
    fireEvent.submit(addressInput().closest('form') as HTMLFormElement)
    expect(api.browserNavigate).toHaveBeenCalledWith({
      sessionID: 'alpha',
      url: 'https://alpha.test/slow'
    })
    act(() => useAppStore.setState({ activeSessionID: 'beta' }))
    await waitFor(() => expect(addressInput().value).toBe('https://beta.test/'))
    await act(async () => {
      navigate.resolve(sessionState('alpha', { url: 'https://alpha.test/slow' }))
      await navigate.promise
    })
    expect(addressInput().value).toBe('https://beta.test/')
  })

  it('ignores a late control result from the previous session', async () => {
    const control = deferred()
    api.browserSetControl.mockReturnValueOnce(control.promise)
    render(<BrowserPane />)
    await waitFor(() => expect(addressInput().value).toBe('https://alpha.test/'))
    fireEvent.click(button('browser.takeOver'))
    expect(api.browserSetControl).toHaveBeenCalledWith({ sessionID: 'alpha', control: 'user' })
    act(() => useAppStore.setState({ activeSessionID: 'beta' }))
    await waitFor(() => expect(addressInput().value).toBe('https://beta.test/'))
    await act(async () => {
      control.resolve(sessionState('alpha', { control: 'user' }))
      await control.promise
    })
    expect(screen.queryByText(label('browser.takenOver'))).toBeNull()
    expect(addressInput().disabled).toBe(true)
  })
})
