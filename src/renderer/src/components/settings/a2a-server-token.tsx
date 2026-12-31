import { label } from '../../../../shared/labels'
import { HintText, MetaText, Row, Stack } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ErrorNote } from './updates-settings-rows'

type CopySource = 'token' | 'url'

interface A2aTokenBlockProps {
  baseId: string
  token: string
  tokenConfigured: boolean
  tokenPersisted: boolean
  secureStorageAvailable: boolean
  clearToken: boolean
  tokenVisible: boolean
  error: string | undefined
  saving: boolean
  copyError: CopySource | null
  onToggleVisible: () => void
  onChange: (token: string) => void
  onGenerate: () => void
  onClear: () => void
  onCopy: () => void
}

function TokenHints({
  baseId,
  preserve,
  replacing,
  clearToken,
  insecure,
  memoryOnly
}: {
  baseId: string
  preserve: boolean
  replacing: boolean
  clearToken: boolean
  insecure: boolean
  memoryOnly: boolean
}): React.JSX.Element {
  return (
    <>
      <HintText id={`${baseId}-token-hint`} className="p-0">
        {label('settings.a2a.tokenHint')}
      </HintText>
      {preserve ? (
        <HintText id={`${baseId}-token-preserve`} className="p-0">
          {label('settings.a2a.tokenPreserveHint')}
        </HintText>
      ) : null}
      {replacing ? (
        <HintText id={`${baseId}-token-replace`} className="p-0">
          {label('settings.a2a.tokenReplaceHint')}
        </HintText>
      ) : null}
      {clearToken ? (
        <HintText id={`${baseId}-token-clear`} className="p-0">
          {label('settings.a2a.tokenClearHint')}
        </HintText>
      ) : null}
      {insecure ? (
        <HintText id={`${baseId}-token-memory`} className="p-0">
          {label('settings.a2a.tokenMemoryFallback')}
        </HintText>
      ) : null}
      {memoryOnly ? (
        <HintText id={`${baseId}-token-session`} className="p-0">
          {label('settings.a2a.tokenSessionOnly')}
        </HintText>
      ) : null}
    </>
  )
}

function TokenButtons({
  tokenConfigured,
  clearToken,
  hasReplacement,
  saving,
  tokenVisible,
  onToggleVisible,
  onGenerate,
  onClear,
  onCopy
}: {
  tokenConfigured: boolean
  clearToken: boolean
  hasReplacement: boolean
  saving: boolean
  tokenVisible: boolean
  onToggleVisible: () => void
  onGenerate: () => void
  onClear: () => void
  onCopy: () => void
}): React.JSX.Element {
  return (
    <Row wrap>
      <Button type="button" variant="outline" size="sm" disabled={saving} onClick={onToggleVisible}>
        {label(tokenVisible ? 'settings.a2a.hideToken' : 'settings.a2a.showToken')}
      </Button>
      <Button type="button" variant="outline" size="sm" disabled={saving} onClick={onGenerate}>
        {label('settings.a2a.generateToken')}
      </Button>
      {tokenConfigured ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={saving || clearToken}
          onClick={onClear}
        >
          {label('settings.a2a.clearToken')}
        </Button>
      ) : null}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={saving || !tokenConfigured || hasReplacement}
        onClick={onCopy}
      >
        {label('settings.a2a.copyToken')}
      </Button>
    </Row>
  )
}

/**
 * When to use: the write-only A2A bearer token field, stored-token status,
 * clear/copy controls and memory-only storage notices.
 */
export function A2aTokenBlock({
  baseId,
  token,
  tokenConfigured,
  tokenPersisted,
  secureStorageAvailable,
  clearToken,
  tokenVisible,
  error,
  saving,
  copyError,
  onToggleVisible,
  onChange,
  onGenerate,
  onClear,
  onCopy
}: A2aTokenBlockProps): React.JSX.Element {
  const errorId = `${baseId}-token-error`
  const preserve = tokenConfigured && !clearToken && token.trim() === ''
  const hasReplacement = token.trim() !== ''
  const replacing = tokenConfigured && !clearToken && hasReplacement
  const memoryOnly = tokenConfigured && !tokenPersisted
  const describedBy = [
    `${baseId}-token-hint`,
    preserve ? `${baseId}-token-preserve` : null,
    replacing ? `${baseId}-token-replace` : null,
    clearToken ? `${baseId}-token-clear` : null,
    !secureStorageAvailable ? `${baseId}-token-memory` : null,
    memoryOnly ? `${baseId}-token-session` : null,
    error ? errorId : null
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <Stack gap={2}>
      <Row wrap className="justify-between">
        <span className="font-medium">{label('settings.a2a.token')}</span>
        <MetaText as="span">
          {label(
            tokenConfigured ? 'settings.a2a.tokenConfigured' : 'settings.a2a.tokenNotConfigured'
          )}
        </MetaText>
      </Row>
      <Input
        id={`${baseId}-token`}
        type={tokenVisible ? 'text' : 'password'}
        value={token}
        disabled={saving}
        aria-label={label('settings.a2a.token')}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)}
      />
      <TokenHints
        baseId={baseId}
        preserve={preserve}
        replacing={replacing}
        clearToken={clearToken}
        insecure={!secureStorageAvailable}
        memoryOnly={memoryOnly}
      />
      {error ? <ErrorNote id={errorId} text={error} /> : null}
      {copyError === 'token' ? <ErrorNote text={label('settings.a2a.copyError')} /> : null}
      <TokenButtons
        tokenConfigured={tokenConfigured}
        clearToken={clearToken}
        hasReplacement={hasReplacement}
        saving={saving}
        tokenVisible={tokenVisible}
        onToggleVisible={onToggleVisible}
        onGenerate={onGenerate}
        onClear={onClear}
        onCopy={onCopy}
      />
    </Stack>
  )
}
