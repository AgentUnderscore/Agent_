import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import {
  embeddingFingerprint,
  OpenAiEmbeddingProvider
} from './embedding-provider'

interface RecordedRequest {
  url: string
  authorization: string | undefined
  body: {
    model: string
    input: string[]
    dimensions?: number
  }
}

function startServer(
  handler: (request: RecordedRequest, response: ServerResponse) => void
): Promise<{ endpoint: string; requests: RecordedRequest[]; close: () => Promise<void> }> {
  const requests: RecordedRequest[] = []
  return new Promise((resolve) => {
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => chunks.push(chunk))
      req.on('end', () => {
        const record: RecordedRequest = {
          url: req.url ?? '',
          authorization: req.headers.authorization,
          body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as RecordedRequest['body']
        }
        requests.push(record)
        handler(record, res)
      })
    })
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      resolve({
        endpoint: `http://127.0.0.1:${port}/v1/embeddings`,
        requests,
        close: () => new Promise<void>((done) => server.close(() => done()))
      })
    })
  })
}

const closers: Array<() => Promise<void>> = []

afterEach(async () => {
  for (const close of closers.splice(0)) await close()
})

describe('OpenAiEmbeddingProvider', () => {
  it('posts batched OpenAI-compatible requests, sends dimensions and orders vectors by index', async () => {
    const server = await startServer((request, response) => {
      response.setHeader('Content-Type', 'application/json')
      const data = request.body.input
        .map((text, index) => ({
          index,
          embedding: [text.length, request.body.input.length, index, 1]
        }))
        .reverse()
      response.end(JSON.stringify({ data }))
    })
    closers.push(server.close)
    const provider = new OpenAiEmbeddingProvider({
      endpoint: server.endpoint,
      model: 'custom-embed',
      dimensions: 4,
      batchSize: 2,
      apiKey: 'secret-key-value'
    })
    const vectors = await provider.embed(['a', 'bb', 'ccc'])
    expect(vectors).toEqual([
      [1, 2, 0, 1],
      [2, 2, 1, 1],
      [3, 1, 0, 1]
    ])
    expect(server.requests).toHaveLength(2)
    expect(server.requests[0]).toMatchObject({
      url: '/v1/embeddings',
      authorization: 'Bearer secret-key-value',
      body: { model: 'custom-embed', input: ['a', 'bb'], dimensions: 4 }
    })
    expect(server.requests[1].body.input).toEqual(['ccc'])
  })

  it('rejects dimension mismatches with a clear hint and never echoes the key', async () => {
    const server = await startServer((request, response) => {
      if (request.url.includes('missing')) {
        response.statusCode = 404
        response.end('not found')
        return
      }
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ data: [{ index: 0, embedding: [1, 2] }] }))
    })
    closers.push(server.close)
    const provider = new OpenAiEmbeddingProvider({
      endpoint: server.endpoint,
      model: 'fixed-model',
      dimensions: 4,
      batchSize: 8,
      apiKey: 'super-secret-key'
    })
    await expect(provider.embed(['x'])).rejects.toThrow(/dimension mismatch: expected 4/)
    const failure = new OpenAiEmbeddingProvider({
      endpoint: `${server.endpoint}/missing`,
      model: 'fixed-model',
      dimensions: 4,
      batchSize: 8,
      apiKey: 'super-secret-key'
    })
    await expect(failure.embed(['x'])).rejects.toThrow(/HTTP 404/)
  })

  it('reports malformed success responses without quoting their body', async () => {
    const server = await startServer((_request, response) => {
      response.statusCode = 200
      response.end('{"secret":"super-secret-key", broken')
    })
    closers.push(server.close)
    const provider = new OpenAiEmbeddingProvider({
      endpoint: server.endpoint,
      model: 'custom-embed',
      dimensions: 4,
      batchSize: 8,
      apiKey: 'super-secret-key'
    })
    const error = await provider.embed(['x']).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('Embedding provider returned an invalid JSON response')
    expect((error as Error).message).not.toContain('super-secret-key')
  })

  it('reports HTTP errors without leaking credentials', async () => {
    const server = await startServer((_request, response) => {
      response.statusCode = 429
      response.end('rate limited')
    })
    closers.push(server.close)
    const provider = new OpenAiEmbeddingProvider({
      endpoint: server.endpoint,
      model: 'custom-embed',
      dimensions: 4,
      batchSize: 8,
      apiKey: 'super-secret-key'
    })
    const error = await provider.embed(['x']).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('HTTP 429')
    expect((error as Error).message).not.toContain('super-secret-key')
  })

  it('uses the local fake endpoint shape for custom models and dimensions', async () => {
    const server = await startServer((request, response) => {
      response.setHeader('Content-Type', 'application/json')
      const dims = request.body.dimensions ?? 0
      response.end(
        JSON.stringify({
          data: request.body.input.map((_text, index) => ({
            index,
            embedding: Array.from({ length: dims }, () => 0.5)
          }))
        })
      )
    })
    closers.push(server.close)
    const provider = new OpenAiEmbeddingProvider({
      endpoint: server.endpoint,
      model: 'local-model',
      dimensions: 6,
      batchSize: 64,
      apiKey: 'key'
    })
    const vectors = await provider.embed(['one', 'two'])
    expect(vectors).toHaveLength(2)
    expect(vectors[0]).toEqual([0.5, 0.5, 0.5, 0.5, 0.5, 0.5])
    expect(vectors[1]).toHaveLength(6)
  })

  it('returns an empty list for empty input without calling the endpoint', async () => {
    const provider = new OpenAiEmbeddingProvider({
      endpoint: 'http://127.0.0.1:1/never',
      model: 'm',
      dimensions: 4,
      batchSize: 8,
      apiKey: 'k',
      fetchImpl: (async () => {
        throw new Error('should not fetch')
      }) as typeof fetch
    })
    await expect(provider.embed([])).resolves.toEqual([])
  })
})

describe('embeddingFingerprint', () => {
  it('changes with endpoint, model or dimensions and ignores anything else', () => {
    const base = embeddingFingerprint({
      endpoint: 'https://example.test/embeddings',
      model: 'embed-a',
      dimensions: 1024
    })
    expect(base).toMatch(/^[0-9a-f]{64}$/)
    expect(
      embeddingFingerprint({
        endpoint: 'https://example.test/embeddings',
        model: 'embed-a',
        dimensions: 1024
      })
    ).toBe(base)
    expect(
      embeddingFingerprint({
        endpoint: 'https://example.test/v2/embeddings',
        model: 'embed-a',
        dimensions: 1024
      })
    ).not.toBe(base)
    expect(
      embeddingFingerprint({
        endpoint: 'https://example.test/embeddings',
        model: 'embed-b',
        dimensions: 1024
      })
    ).not.toBe(base)
    expect(
      embeddingFingerprint({
        endpoint: 'https://example.test/embeddings',
        model: 'embed-a',
        dimensions: 768
      })
    ).not.toBe(base)
  })
})
