import type { ReactNode } from 'react'
import { label } from '../../../../shared/labels'
import type { Message, MessagePart } from '../../../../shared/harness/domain'
import { FieldLabel, MetaText, Stack, Title } from '@/components/common'
import { formatDataPart, localTime } from './room-format'

const READ_ROW_CLASS = 'flex flex-col gap-1 border-b border-border/60 py-3 text-sm last:border-b-0'
const OUTPUT_CLASS =
  'max-h-60 overflow-auto rounded-md border border-border/60 bg-muted/30 p-2 font-mono text-xs whitespace-pre-wrap break-words'

/** When to use: group one room detail section under a consistent semantic heading. */
export function RoomSection({
  title,
  children
}: {
  title: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <Stack as="section" gap={2}>
      <Title as="h2">{title}</Title>
      {children}
    </Stack>
  )
}

/** When to use: wrap one divider-separated room row as a div or list item. */
export function RoomRow({
  as: Tag = 'div',
  children
}: {
  as?: 'div' | 'li'
  children: ReactNode
}): React.JSX.Element {
  return <Tag className={READ_ROW_CLASS}>{children}</Tag>
}

/** When to use: show a room output block as a labelled, focusable, scrollable pre. */
export function RoomOutput({
  labelText,
  children
}: {
  labelText: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <pre tabIndex={0} aria-label={labelText} className={OUTPUT_CLASS}>
      {children}
    </pre>
  )
}

/** When to use: render every text, file and data part of a message or artifact. */
export function RoomParts({
  parts,
  labelText
}: {
  parts: MessagePart[]
  labelText: string
}): React.JSX.Element {
  return (
    <Stack gap={1}>
      {parts.map((part, index) => {
        if (part.kind === 'text') {
          return (
            <RoomOutput key={`text-${index}`} labelText={labelText}>
              {part.text}
            </RoomOutput>
          )
        }
        if (part.kind === 'file') {
          return (
            <RoomOutput key={`file-${index}`} labelText={labelText}>
              {label('rooms.part.file', { name: part.name ?? part.uri, uri: part.uri })}
            </RoomOutput>
          )
        }
        return (
          <Stack key={`data-${index}`} gap={1}>
            <FieldLabel>{label('rooms.part.data')}</FieldLabel>
            <RoomOutput labelText={labelText}>{formatDataPart(part.data)}</RoomOutput>
          </Stack>
        )
      })}
    </Stack>
  )
}

/** When to use: show one room message with its route, local time and every part. */
export function RoomMessage({ message }: { message: Message }): React.JSX.Element {
  const time = localTime(message.createdAt)
  const route = label('rooms.message.route', { from: message.from, to: message.to, time })
  return (
    <RoomRow as="li">
      <MetaText as="div">
        <time dateTime={new Date(message.createdAt).toISOString()}>{route}</time>
      </MetaText>
      <RoomParts parts={message.parts} labelText={route} />
    </RoomRow>
  )
}
