import { useWorkspaceTarget } from '@/hooks/use-workspace-target'
import { ImageGallery } from './image-gallery'
import { ReplyMarkdown } from './reply-markdown'
import { resolveReplyImage } from './reply-image'
import { groupMarkdownImages, splitMarkdownImages, type MarkdownImageRef } from './split-images'

/**
 * One run of a reply's images, resolved against the workspace and laid out as a
 * gallery, so a reply that shows several examples lets the viewer step between
 * them. An image with no servable source is left out rather than drawn broken.
 */
function GalleryBlock({ images }: { images: MarkdownImageRef[] }): React.JSX.Element | null {
  const target = useWorkspaceTarget()
  const shown = images.flatMap((image) => {
    const resolved = resolveReplyImage(image.src, target)
    return resolved ? [{ ...resolved, alt: image.alt }] : []
  })
  if (shown.length === 0) return null
  return (
    <div className="my-2">
      <ImageGallery images={shown} />
    </div>
  )
}

/**
 * When to use: render a reply's prose with image runs lifted out of the
 * markdown renderer into the transcript gallery block.
 * @primitive Reply prose and gallery block used by the chat turn view.
 */
export function ReplyTextView({
  text,
  id,
  quoteName
}: {
  text: string
  id: string
  quoteName?: string
}): React.JSX.Element {
  return (
    <div className="min-w-0 text-sm leading-relaxed">
      {groupMarkdownImages(splitMarkdownImages(text)).map((block, index) =>
        block.kind === 'gallery' ? (
          <GalleryBlock key={`${id}:gallery:${index}`} images={block.images} />
        ) : (
          <ReplyMarkdown key={`${id}:text:${index}`} text={block.text} quoteName={quoteName} />
        )
      )}
    </div>
  )
}
