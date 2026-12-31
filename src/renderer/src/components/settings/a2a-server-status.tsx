import { label } from '../../../../shared/labels'
import type { A2aExposureStatus, A2aServerStatus } from '../../../../shared/a2a-server'
import { MetaText, Row, Stack, WrapText } from '@/components/common'
import { Button } from '@/components/ui/button'
import { safeA2aStatusDetail } from './a2a-server-model'
import { InfoRow } from './settings-section'
import { ErrorNote } from './updates-settings-rows'

type CopySource = 'token' | 'url'

const STATUS_LABEL_KEYS = {
  running: 'settings.a2a.running',
  stopped: 'settings.a2a.stopped',
  unavailable: 'settings.a2a.unavailable'
} as const

function UrlValue({ url }: { url: string }): React.JSX.Element {
  return <span className="min-w-0 break-all font-mono text-xs">{url}</span>
}

function UrlLine({
  url,
  copyLabel,
  onCopy
}: {
  url: string
  copyLabel: string
  onCopy: () => void
}): React.JSX.Element {
  return (
    <Row wrap>
      <UrlValue url={url} />
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-auto max-w-full whitespace-normal wrap-anywhere"
        onClick={onCopy}
      >
        {copyLabel}
      </Button>
    </Row>
  )
}

function StatusExposureItem({
  exposure,
  onCopy
}: {
  exposure: A2aExposureStatus
  onCopy: (text: string, source: CopySource) => void
}): React.JSX.Element {
  const cardUrl = exposure.cardUrl
  const rpcUrl = exposure.jsonRpcUrl
  return (
    <li className="flex flex-col gap-2 border-b border-border/60 py-2 last:border-b-0">
      <WrapText as="span" className="font-medium">
        {exposure.name}
      </WrapText>
      {!exposure.available ? (
        <ErrorNote
          text={label('settings.a2a.exposureUnavailable')}
          detail={safeA2aStatusDetail(exposure.error)}
        />
      ) : null}
      {cardUrl ? (
        <Stack gap={1}>
          <MetaText as="span">{label('settings.a2a.cardUrl')}</MetaText>
          <UrlLine
            url={cardUrl}
            copyLabel={label('settings.a2a.copyCard', { id: exposure.id })}
            onCopy={() => onCopy(cardUrl, 'url')}
          />
        </Stack>
      ) : null}
      {rpcUrl ? (
        <Stack gap={1}>
          <MetaText as="span">{label('settings.a2a.jsonRpcUrl')}</MetaText>
          <UrlLine
            url={rpcUrl}
            copyLabel={label('settings.a2a.copyRpc', { id: exposure.id })}
            onCopy={() => onCopy(rpcUrl, 'url')}
          />
        </Stack>
      ) : null}
    </li>
  )
}

/** When to use: showing live A2A server status, endpoints and per-exposure availability. */
export function A2aStatusBlock({
  status,
  refreshing,
  saving,
  refreshError,
  notice,
  copyError,
  onRefresh,
  copyText
}: {
  status: A2aServerStatus
  refreshing: boolean
  saving: boolean
  refreshError: string | null
  notice: boolean
  copyError: CopySource | null
  onRefresh: () => Promise<void>
  copyText: (text: string, source: CopySource) => void
}): React.JSX.Element {
  const statusKey = !status.available
    ? STATUS_LABEL_KEYS.unavailable
    : status.running
      ? STATUS_LABEL_KEYS.running
      : STATUS_LABEL_KEYS.stopped
  return (
    <Stack gap={2}>
      <Row wrap className="justify-between">
        <span className="font-medium">{label('settings.a2a.status')}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={saving || refreshing}
          aria-busy={refreshing || undefined}
          onClick={() => void onRefresh()}
        >
          {label('settings.a2a.refresh')}
        </Button>
      </Row>
      <span className="font-medium">{label(statusKey)}</span>
      {status.error ? (
        <ErrorNote
          text={label('settings.a2a.serverError')}
          detail={safeA2aStatusDetail(status.error)}
        />
      ) : null}
      <InfoRow title={label('settings.a2a.mode')} container="a2a">
        {label(status.mode === 'lan' ? 'settings.a2a.lan' : 'settings.a2a.loopback')}
      </InfoRow>
      {status.baseUrl ? (
        <InfoRow title={label('settings.a2a.baseUrl')} container="a2a">
          <UrlValue url={status.baseUrl} />
        </InfoRow>
      ) : null}
      {status.port !== undefined ? (
        <InfoRow title={label('settings.a2a.port')} container="a2a">
          {String(status.port)}
        </InfoRow>
      ) : null}
      {status.exposures.length > 0 ? (
        <ul aria-label={label('settings.a2a.status')}>
          {status.exposures.map((exposure) => (
            <StatusExposureItem key={exposure.id} exposure={exposure} onCopy={copyText} />
          ))}
        </ul>
      ) : null}
      {refreshError !== null ? (
        <ErrorNote text={label('settings.a2a.refreshError')} detail={refreshError} />
      ) : null}
      {copyError === 'url' ? <ErrorNote text={label('settings.a2a.copyError')} /> : null}
      {notice ? (
        <MetaText as="p" role="status" wrap>
          {label('settings.a2a.changedElsewhere')}
        </MetaText>
      ) : null}
    </Stack>
  )
}
