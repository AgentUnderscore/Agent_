/**
 * When to use: a Set-of-Marks screenshot asked for detail="economy" — resize the
 * PNG to at most 640px wide and encode it as JPEG for a much smaller image part.
 */
export async function encodeEconomyJpeg(
  png: Uint8Array
): Promise<{ data: Uint8Array; mimeType: 'image/jpeg' }> {
  const { nativeImage } = await import('electron')
  const image = nativeImage.createFromBuffer(Buffer.from(png))
  const width = image.getSize().width
  const resized = width > 640 ? image.resize({ width: 640, quality: 'good' }) : image
  return { data: resized.toJPEG(60), mimeType: 'image/jpeg' }
}
