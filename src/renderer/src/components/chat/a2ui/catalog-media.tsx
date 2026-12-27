/* eslint-disable react-refresh/only-export-components -- Catalog registries are built once, not hot-refreshed as React components. */
import { useRef, useState } from 'react'
import { CommonSchemas } from '@a2ui/web_core/v1_0'
import { createComponentImplementation } from '@a2ui/react'
import { Check, Maximize2 } from 'lucide-react'
import { cn } from 'cn'
import { z } from 'zod3'
import { label } from '../../../../../shared/labels'
import { useWorkspaceTarget } from '@/hooks/use-workspace-target'
import { Button } from '@/components/ui/button'
import type { FileTarget } from '@/lib/file-url'
import { ImageGallery as TranscriptImageGallery } from '../image-gallery'
import { ImageLightbox } from '../image-lightbox'
import { resolveReplyImage } from '../reply-image'
import type { A2uiBuildChild, A2uiChildren } from './catalog-kit'
import { FieldHeading } from './catalog-field'
import { ROW_WRAP_CLASS, STACK_CLASS } from './catalog-styles'

const galleryItemSchema = z
  .object({
    id: z.string().min(1).max(80),
    src: CommonSchemas.DynamicString,
    alt: CommonSchemas.DynamicString.optional(),
    caption: CommonSchemas.DynamicString.optional()
  })
  .strict()

const imagesProp = z.array(galleryItemSchema).min(1).max(12)

interface ResolvedGalleryItem {
  id: string
  alt: string
  caption?: string
  src: string
  path?: string
}

interface GallerySource {
  id: string
  src?: unknown
  alt?: unknown
  caption?: unknown
}

function resolveGallery(
  images: ReadonlyArray<GallerySource>,
  target: FileTarget | null
): ResolvedGalleryItem[] {
  return images.flatMap((item) => {
    if (typeof item.src !== 'string') return []
    const resolved = resolveReplyImage(item.src, target)
    if (!resolved) return []
    const alt = (typeof item.alt === 'string' && item.alt.trim()) || item.id
    return [
      {
        id: item.id,
        alt,
        src: resolved.src,
        ...(resolved.path ? { path: resolved.path } : {}),
        ...(typeof item.caption === 'string' && item.caption ? { caption: item.caption } : {})
      }
    ]
  })
}

const ImageGridApi = {
  name: 'ImageGrid',
  schema: z
    .object({
      label: CommonSchemas.DynamicString.optional(),
      description: CommonSchemas.DynamicString.optional(),
      images: imagesProp,
      selected: CommonSchemas.DynamicString,
      onSelect: CommonSchemas.Action.optional()
    })
    .strict()
}

interface GalleryTileProps {
  item: ResolvedGalleryItem
  selected: boolean
  onChoose: (id: string) => void
  onOpen: (index: number, button: HTMLButtonElement) => void
  index: number
}

function GalleryTile({
  item,
  selected,
  onChoose,
  onOpen,
  index
}: GalleryTileProps): React.JSX.Element {
  return (
    <div
      className={cn(
        'group relative min-w-0 overflow-hidden rounded-lg border bg-muted/20 transition-colors',
        selected ? 'border-primary ring-2 ring-ring/40' : 'border-border'
      )}
    >
      <button
        type="button"
        aria-pressed={selected}
        onClick={() => onChoose(item.id)}
        className="block w-full cursor-pointer text-left outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/50"
      >
        <img
          src={item.src}
          alt={item.alt}
          loading="lazy"
          draggable={false}
          className="aspect-[4/3] w-full object-cover"
        />
        <span className="flex min-w-0 items-center gap-2 px-2.5 py-2 text-xs">
          {selected ? (
            <Check aria-hidden="true" className={cn('size-3.5 shrink-0 text-primary')} />
          ) : null}
          <span className={cn('min-w-0 flex-1')}>
            <span className="block truncate font-medium text-foreground">{item.alt}</span>
            {item.caption ? (
              <span className="mt-0.5 block text-muted-foreground">{item.caption}</span>
            ) : null}
          </span>
          {selected ? (
            <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
              {label('chat.a2ui.image.selected')}
            </span>
          ) : null}
        </span>
      </button>
      <Button
        type="button"
        variant="secondary"
        size="icon-sm"
        className="absolute top-2 right-2 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
        aria-label={label('chat.a2ui.image.view', { name: item.alt })}
        onClick={(event) => onOpen(index, event.currentTarget)}
      >
        <Maximize2 aria-hidden="true" />
      </Button>
    </div>
  )
}

const ImageGrid = createComponentImplementation(ImageGridApi, ({ props }) => {
  const target = useWorkspaceTarget()
  const [opened, setOpened] = useState<number | null>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const frame = useRef<HTMLDivElement | null>(null)
  const items = resolveGallery(props.images, target)
  if (items.length === 0) return null
  const viewerImages = items.map((item) => ({
    src: item.src,
    alt: item.alt,
    ...(item.path ? { path: item.path } : {})
  }))
  const choose = (id: string): void => {
    if (props.selected === id) return
    props.setSelected(id)
    void props.onSelect?.()
  }
  const open = (index: number, button: HTMLButtonElement): void => {
    opener.current = button
    setOpened(index)
  }
  return (
    <div ref={frame} tabIndex={-1} className={STACK_CLASS.lg}>
      <FieldHeading title={props.label} hint={props.description} />
      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item, index) => (
          <GalleryTile
            key={item.id}
            item={item}
            index={index}
            selected={props.selected === item.id}
            onChoose={choose}
            onOpen={open}
          />
        ))}
      </div>
      <ImageLightbox
        images={viewerImages}
        index={opened ?? 0}
        open={opened !== null}
        onIndexChange={setOpened}
        onClose={() => setOpened(null)}
        returnFocus={opener}
        fallbackFocus={frame}
      />
    </div>
  )
})

const ImageGalleryApi = {
  name: 'ImageGallery',
  schema: z
    .object({
      label: CommonSchemas.DynamicString.optional(),
      description: CommonSchemas.DynamicString.optional(),
      images: imagesProp
    })
    .strict()
}

const ImageGallery = createComponentImplementation(ImageGalleryApi, ({ props }) => {
  const target = useWorkspaceTarget()
  const items = resolveGallery(props.images, target)
  if (items.length === 0) return null
  const gallery = items.map((item) => ({
    src: item.src,
    alt: item.alt,
    ...(item.path ? { path: item.path } : {})
  }))
  return (
    <div className={STACK_CLASS.lg}>
      <FieldHeading title={props.label} hint={props.description} />
      <TranscriptImageGallery images={gallery} />
    </div>
  )
})

interface ResolvedChild {
  key: string
  node: React.ReactNode
}

/** Resolve one A2UI child reference, including the key and data path of a template. */
function resolveChild(
  child: A2uiChildren[number],
  index: number,
  buildChild: A2uiBuildChild
): ResolvedChild {
  const id = typeof child === 'string' ? child : child.id
  const basePath = typeof child === 'string' ? undefined : child.basePath
  return {
    key: `${id}:${basePath ?? index}`,
    node: basePath === undefined ? buildChild(id) : buildChild(id, basePath)
  }
}

function CarouselChild({
  child,
  index,
  buildChild
}: {
  child: A2uiChildren[number]
  index: number
  buildChild: A2uiBuildChild
}): React.JSX.Element {
  const { key, node } = resolveChild(child, index, buildChild)
  return (
    <div key={key} className="min-w-[260px] max-w-md shrink-0 snap-start self-stretch">
      {node}
    </div>
  )
}

const CarouselApi = {
  name: 'Carousel',
  schema: z
    .object({
      label: CommonSchemas.DynamicString.optional(),
      children: CommonSchemas.ChildList
    })
    .strict()
}

const Carousel = createComponentImplementation(CarouselApi, ({ props, buildChild }) => (
  <div
    role="group"
    tabIndex={0}
    aria-label={props.label ?? label('chat.a2ui.carousel.label')}
    className="flex min-w-0 snap-x snap-mandatory gap-3 overflow-x-auto pb-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
  >
    {(props.children ?? []).map((child, index) => (
      <CarouselChild key={index} child={child} index={index} buildChild={buildChild} />
    ))}
  </div>
))

const PreviewApi = {
  name: 'Preview',
  schema: z
    .object({
      label: CommonSchemas.DynamicString.optional(),
      description: CommonSchemas.DynamicString.optional(),
      children: CommonSchemas.ChildList
    })
    .strict()
}

const Preview = createComponentImplementation(PreviewApi, ({ props, buildChild }) => (
  <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card p-3">
    <div className={STACK_CLASS.xs}>
      <FieldHeading title={props.label} hint={props.description} />
    </div>
    <div
      inert
      aria-hidden="true"
      data-a2ui-preview=""
      onClickCapture={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      className="pointer-events-none min-w-0 select-none"
    >
      {props.children?.map((child, index) => {
        const { key, node } = resolveChild(child, index, buildChild)
        return (
          <div key={key} className={STACK_CLASS.lg}>
            {node}
          </div>
        )
      })}
    </div>
  </div>
))

const VariantChoiceApi = {
  name: 'VariantChoice',
  schema: z
    .object({
      label: CommonSchemas.DynamicString,
      selectedLabel: CommonSchemas.DynamicString.optional(),
      badge: CommonSchemas.DynamicString.optional(),
      value: z.string().min(1).max(80),
      selected: CommonSchemas.DynamicString,
      onChoose: CommonSchemas.Action
    })
    .strict()
}

const VariantChoice = createComponentImplementation(VariantChoiceApi, ({ props }) => {
  const chosen = props.selected === props.value
  const locked = Boolean(props.selected) && !chosen
  const text = chosen ? (props.selectedLabel ?? label('chat.a2ui.variant.selected')) : props.label
  return (
    <div className={ROW_WRAP_CLASS}>
      <Button
        type="button"
        variant={chosen ? 'default' : 'outline'}
        disabled={chosen || locked}
        onClick={() => {
          if (chosen || locked) return
          props.setSelected(props.value)
          void props.onChoose()
        }}
      >
        {chosen ? <Check aria-hidden="true" data-icon="inline-start" /> : null}
        {text}
      </Button>
      {props.badge ? (
        <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          {props.badge}
        </span>
      ) : null}
    </div>
  )
})

/** Media and selection entries of the app A2UI catalog. */
export const mediaComponents = [ImageGrid, ImageGallery, Carousel, Preview, VariantChoice]
