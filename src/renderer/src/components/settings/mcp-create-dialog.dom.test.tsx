// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label } from '../../../../shared/labels'
import { McpCreateDialog } from './mcp-create-dialog'

function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

let mcpSecretStorageAvailable: ReturnType<typeof vi.fn>

beforeEach(() => {
  mcpSecretStorageAvailable = vi.fn(async () => true)
  Object.defineProperty(window, 'api', {
    value: { mcpSecretStorageAvailable },
    configurable: true
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function renderDialog(): {
  onAdd: ReturnType<typeof vi.fn>
  onOpenChange: ReturnType<typeof vi.fn>
  onCreated: ReturnType<typeof vi.fn>
} {
  const onAdd = vi.fn(async (): Promise<void> => undefined)
  const onOpenChange = vi.fn()
  const onCreated = vi.fn()
  render(
    <McpCreateDialog
      open
      onOpenChange={onOpenChange}
      existingNames={[]}
      busy={false}
      onAdd={onAdd}
      onCreated={onCreated}
    />
  )
  return { onAdd, onOpenChange, onCreated }
}

const fallback = label('settings.mcp.create.environmentMemoryFallback')

function environmentField(): HTMLTextAreaElement {
  return screen.getByLabelText(label('settings.mcp.create.environment')) as HTMLTextAreaElement
}

describe('McpCreateDialog secret storage', () => {
  it('shows the session-only notice when keychain storage is unavailable', async () => {
    mcpSecretStorageAvailable.mockResolvedValueOnce(false)
    renderDialog()

    const notice = await screen.findByText(fallback)
    expect(environmentField().getAttribute('aria-describedby')?.split(/\s+/)).toContain(notice.id)
  })

  it('treats a rejected availability check as unavailable', async () => {
    mcpSecretStorageAvailable.mockRejectedValueOnce(new Error('keychain offline'))
    renderDialog()

    await screen.findByText(fallback)
  })

  it('hides the notice when keychain storage is available', async () => {
    const pending = deferred<boolean>()
    mcpSecretStorageAvailable.mockReturnValueOnce(pending.promise)
    renderDialog()
    expect(screen.queryByText(fallback)).toBeNull()

    await act(async () => {
      pending.resolve(true)
    })
    expect(screen.queryByText(fallback)).toBeNull()
  })

  it('submits environment values as a map and clears the draft after saving', async () => {
    mcpSecretStorageAvailable.mockResolvedValueOnce(false)
    const { onAdd, onOpenChange } = renderDialog()
    await screen.findByText(fallback)

    fireEvent.change(screen.getByLabelText(label('settings.mcp.create.name')), {
      target: { value: 'Files' }
    })
    fireEvent.change(screen.getByLabelText(label('settings.mcp.create.command')), {
      target: { value: 'npx -y files-mcp' }
    })
    fireEvent.change(environmentField(), {
      target: { value: 'FILES_TOKEN=secret-value\nROOT=/tmp/root' }
    })
    fireEvent.click(screen.getByRole('button', { name: label('settings.mcp.create.submit') }))

    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1))
    expect(onAdd).toHaveBeenCalledWith({
      name: 'Files',
      transport: 'local',
      command: 'npx -y files-mcp',
      environment: { FILES_TOKEN: 'secret-value', ROOT: '/tmp/root' }
    })
    await waitFor(() => expect(environmentField().value).toBe(''))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(document.body.textContent).not.toContain('secret-value')
  })
})
