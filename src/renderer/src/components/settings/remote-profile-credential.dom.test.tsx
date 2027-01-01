// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RemoteProfileCredentialState } from '../../../../shared/harness'
import { label } from '../../../../shared/labels'
import { RemoteProfileCredential } from './remote-profile-credential'
import type { RemoteAuth, RemoteProfileKind } from './remote-profiles-model'

const CONFIGURED: RemoteProfileCredentialState = { configured: true, persisted: true }
const NOT_CONFIGURED: RemoteProfileCredentialState = { configured: false, persisted: false }

interface CredentialProps {
  kind: RemoteProfileKind
  auth: RemoteAuth
  credential: RemoteProfileCredentialState | undefined
  error: string | null
  pending: 'set' | 'clear' | null
  disabled: boolean
  onSet: (secret: string) => Promise<boolean>
  onClear: () => Promise<boolean>
}

function setup(overrides: Partial<CredentialProps> = {}): {
  onSet: ReturnType<typeof vi.fn>
  onClear: ReturnType<typeof vi.fn>
} {
  const onSet = vi.fn(async (): Promise<boolean> => true)
  const onClear = vi.fn(async (): Promise<boolean> => true)
  render(
    <RemoteProfileCredential
      kind={overrides.kind ?? 'opencode'}
      auth={overrides.auth ?? 'basic'}
      credential={overrides.credential}
      error={overrides.error ?? null}
      pending={overrides.pending ?? null}
      disabled={overrides.disabled ?? false}
      onSet={overrides.onSet ?? onSet}
      onClear={overrides.onClear ?? onClear}
    />
  )
  return { onSet, onClear }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('RemoteProfileCredential', () => {
  it('shows the unknown status and immediate hint with no control for an unauthenticated profile', () => {
    setup({ auth: 'none', credential: undefined })

    expect(screen.getByText(label('harnesses.remote.credential'))).toBeTruthy()
    expect(screen.getByText(label('harnesses.remote.credentialUnknown'))).toBeTruthy()
    expect(screen.getByText(label('harnesses.remote.credentialImmediate'))).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each([
    ['opencode', 'harnesses.remote.clearPassword'],
    ['a2a', 'harnesses.remote.clearToken']
  ] as const)(
    'offers the %s clear control for a configured credential without an auth mode',
    (kind, clearKey) => {
      const { onClear } = setup({ kind, auth: 'none', credential: CONFIGURED })

      expect(screen.getByText(label('harnesses.remote.credentialPersisted'))).toBeTruthy()
      expect(screen.queryByRole('textbox')).toBeNull()
      const clear = screen.getByRole('button', { name: label(clearKey) }) as HTMLButtonElement
      expect(clear.disabled).toBe(false)

      fireEvent.click(clear)
      expect(onClear).toHaveBeenCalledTimes(1)
    }
  )

  it('renders a write-only password field for HTTP Basic that clears after a completed set', async () => {
    const { onSet } = setup({ auth: 'basic', credential: NOT_CONFIGURED })

    const input = screen.getByLabelText(label('harnesses.remote.password')) as HTMLInputElement
    expect(input.type).toBe('password')
    expect(input.getAttribute('autocomplete')).toBe('new-password')
    expect(input.getAttribute('spellcheck')).toBe('false')
    expect(input.value).toBe('')
    expect(screen.getByText(label('harnesses.remote.credentialMissing'))).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: label('harnesses.remote.clearPassword') })
    ).toBeNull()

    fireEvent.change(input, { target: { value: 'typed-secret' } })
    expect(input.value).toBe('typed-secret')
    fireEvent.click(screen.getByRole('button', { name: label('harnesses.remote.setPassword') }))
    expect(onSet).toHaveBeenCalledWith('typed-secret')
    await waitFor(() => expect(input.value).toBe(''))
  })

  it('keeps the typed secret when the credential operation does not run', async () => {
    setup({ auth: 'basic', credential: NOT_CONFIGURED, onSet: vi.fn(async () => false) })

    const input = screen.getByLabelText(label('harnesses.remote.password')) as HTMLInputElement
    fireEvent.change(input, { target: { value: 'stays-typed' } })
    fireEvent.click(screen.getByRole('button', { name: label('harnesses.remote.setPassword') }))

    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: label('harnesses.remote.settingCredential') })
      ).toBeNull()
    )
    expect(input.value).toBe('stays-typed')
  })

  it('renders the bearer token field and clear token action for an A2A bearer credential', () => {
    const { onClear, onSet } = setup({ kind: 'a2a', auth: 'bearer', credential: CONFIGURED })

    const input = screen.getByLabelText(label('harnesses.remote.token')) as HTMLInputElement
    expect(input.type).toBe('password')
    expect(input.value).toBe('')
    expect(screen.getByText(label('harnesses.remote.credentialPersisted'))).toBeTruthy()

    fireEvent.change(input, { target: { value: 'secret-token' } })
    fireEvent.click(screen.getByRole('button', { name: label('harnesses.remote.setToken') }))
    expect(onSet).toHaveBeenCalledWith('secret-token')

    fireEvent.click(screen.getByRole('button', { name: label('harnesses.remote.clearToken') }))
    expect(onClear).toHaveBeenCalledTimes(1)
  })

  it('shows the pending set label with a busy disabled set control', () => {
    setup({ pending: 'set', disabled: true, credential: CONFIGURED, auth: 'basic' })

    const setting = screen.getByRole('button', {
      name: label('harnesses.remote.settingCredential')
    }) as HTMLButtonElement
    expect(setting.disabled).toBe(true)
    expect(setting.getAttribute('aria-busy')).toBe('true')
    const clear = screen.getByRole('button', {
      name: label('harnesses.remote.clearPassword')
    }) as HTMLButtonElement
    expect(clear.disabled).toBe(true)
    expect(clear.getAttribute('aria-busy')).toBeNull()
    expect(
      (screen.getByLabelText(label('harnesses.remote.password')) as HTMLInputElement).disabled
    ).toBe(true)
  })

  it('shows the pending clear label with a busy disabled clear control', () => {
    setup({ kind: 'a2a', auth: 'bearer', pending: 'clear', disabled: true, credential: CONFIGURED })

    const clearing = screen.getByRole('button', {
      name: label('harnesses.remote.clearingCredential')
    }) as HTMLButtonElement
    expect(clearing.disabled).toBe(true)
    expect(clearing.getAttribute('aria-busy')).toBe('true')
    const set = screen.getByRole('button', {
      name: label('harnesses.remote.setToken')
    }) as HTMLButtonElement
    expect(set.disabled).toBe(true)
    expect(set.getAttribute('aria-busy')).toBeNull()
  })

  it('shows the credential error beside the secret field', () => {
    setup({
      auth: 'basic',
      credential: NOT_CONFIGURED,
      error: label('harnesses.remote.credentialError')
    })

    const input = screen.getByLabelText(label('harnesses.remote.password')) as HTMLInputElement
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const errorId = input
      .getAttribute('aria-describedby')
      ?.split(' ')
      .find((value) => value.endsWith('-error'))
    expect(document.getElementById(errorId ?? '')?.textContent).toBe(
      label('harnesses.remote.credentialError')
    )
  })

  it('shows the credential error as a note when no auth mode needs a secret', () => {
    setup({
      kind: 'a2a',
      auth: 'none',
      credential: CONFIGURED,
      error: label('harnesses.remote.credentialError')
    })

    expect(screen.getByRole('alert').textContent).toBe(label('harnesses.remote.credentialError'))
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})
