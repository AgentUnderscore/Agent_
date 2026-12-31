import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AcpWorkspaceFs } from './acp-workspace-fs'

const dirs: string[] = []

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('AcpWorkspaceFs reads', () => {
  it('reads whole files and 1-based line windows, including CRLF', async () => {
    const workspace = tempDir('acp-fs-read-')
    const fs = new AcpWorkspaceFs(workspace)
    const path = join(workspace, 'lines.txt')
    writeFileSync(path, 'a\nb\nc\n', 'utf8')

    await expect(fs.read({ path, sessionId: 's' })).resolves.toEqual({ content: 'a\nb\nc\n' })
    await expect(fs.read({ path, sessionId: 's', line: 2, limit: 2 })).resolves.toEqual({
      content: 'b\nc'
    })
    await expect(fs.read({ path, sessionId: 's', line: 2 })).resolves.toEqual({
      content: 'b\nc\n'
    })
    await expect(fs.read({ path, sessionId: 's', line: 3, limit: 1 })).resolves.toEqual({
      content: 'c'
    })
    await expect(fs.read({ path, sessionId: 's', line: 99 })).resolves.toEqual({ content: '' })
    await expect(fs.read({ path, sessionId: 's', limit: 2 })).resolves.toEqual({
      content: 'a\nb'
    })

    const crlf = join(workspace, 'crlf.txt')
    writeFileSync(crlf, 'x\r\ny\r\nz', 'utf8')
    await expect(fs.read({ path: crlf, sessionId: 's', line: 2, limit: 1 })).resolves.toEqual({
      content: 'y'
    })
  })

  it('rejects invalid line and limit values and missing files', async () => {
    const workspace = tempDir('acp-fs-invalid-')
    const fs = new AcpWorkspaceFs(workspace)
    const path = join(workspace, 'file.txt')
    writeFileSync(path, 'one\ntwo', 'utf8')

    for (const line of [0, -1, 1.5]) {
      await expect(fs.read({ path, sessionId: 's', line })).rejects.toThrow(
        'File line must be a positive integer'
      )
    }
    for (const limit of [0, 1.5]) {
      await expect(fs.read({ path, sessionId: 's', line: 1, limit })).rejects.toThrow(
        'File limit must be a positive integer'
      )
      await expect(fs.read({ path, sessionId: 's', limit })).rejects.toThrow(
        'File limit must be a positive integer'
      )
    }
    await expect(fs.read({ path: join(workspace, 'missing.txt'), sessionId: 's' })).rejects.toThrow(
      `File does not exist: ${join(workspace, 'missing.txt')}`
    )
  })
})

describe('AcpWorkspaceFs writes', () => {
  it('creates files and missing parent directories inside the workspace', async () => {
    const workspace = tempDir('acp-fs-write-')
    const fs = new AcpWorkspaceFs(workspace)
    const target = join(workspace, 'nested', 'deeper', 'out.txt')

    await expect(fs.write({ path: target, content: 'hello', sessionId: 's' })).resolves.toEqual({})
    expect(readFileSync(target, 'utf8')).toBe('hello')
  })

  it('rejects non-text content and relative paths for reads and writes', async () => {
    const workspace = tempDir('acp-fs-rel-')
    const fs = new AcpWorkspaceFs(workspace)
    const target = join(workspace, 'file.txt')

    await expect(
      fs.write({ path: target, content: 123 as never, sessionId: 's' })
    ).rejects.toThrow('File content must be text')
    await expect(fs.read({ path: 'relative.txt', sessionId: 's' })).rejects.toThrow(
      'Path must be absolute: relative.txt'
    )
    await expect(
      fs.write({ path: 'relative.txt', content: 'x', sessionId: 's' })
    ).rejects.toThrow('Path must be absolute: relative.txt')
    expect(existsSync(join(workspace, 'relative.txt'))).toBe(false)
  })

  it('rejects lexical escapes, dot-dot paths and sibling-prefix paths', async () => {
    const workspace = tempDir('acp-fs-escape-')
    const outside = tempDir('acp-fs-outside-')
    const sibling = `${workspace}-evil`
    mkdirSync(sibling)
    writeFileSync(join(outside, 'secret.txt'), 'secret', 'utf8')
    writeFileSync(join(sibling, 'file.txt'), 'secret', 'utf8')
    const fs = new AcpWorkspaceFs(workspace)

    for (const path of [join(outside, 'secret.txt'), join(sibling, 'file.txt')]) {
      await expect(fs.read({ path, sessionId: 's' })).rejects.toThrow(
        'Path is outside the session workspace'
      )
    }
    for (const path of [
      join(outside, 'secret.txt'),
      join(sibling, 'file.txt'),
      join(outside, 'new.txt'),
      join(sibling, 'new.txt'),
      join(workspace, 'sub', '..', '..', 'escape.txt'),
      resolve(workspace, '..', 'escape.txt')
    ]) {
      await expect(fs.write({ path, content: 'x', sessionId: 's' })).rejects.toThrow(
        'Path is outside the session workspace'
      )
    }
    expect(readFileSync(join(outside, 'secret.txt'), 'utf8')).toBe('secret')
    expect(existsSync(join(outside, 'new.txt'))).toBe(false)
    expect(existsSync(join(outside, 'escape.txt'))).toBe(false)
  })

  it('rejects reads and writes that escape through a symlinked directory', async () => {
    const workspace = tempDir('acp-fs-symlink-')
    const outside = tempDir('acp-fs-symlink-out-')
    writeFileSync(join(outside, 'secret.txt'), 'secret', 'utf8')
    const link = join(workspace, 'link')
    symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir')
    const fs = new AcpWorkspaceFs(workspace)

    await expect(fs.read({ path: join(link, 'secret.txt'), sessionId: 's' })).rejects.toThrow(
      'Path is outside the session workspace'
    )
    await expect(
      fs.write({ path: join(link, 'written.txt'), content: 'x', sessionId: 's' })
    ).rejects.toThrow('Path is outside the session workspace')
    await expect(
      fs.write({ path: join(link, 'nested', 'written.txt'), content: 'x', sessionId: 's' })
    ).rejects.toThrow('Path is outside the session workspace')
    expect(existsSync(join(outside, 'written.txt'))).toBe(false)
  })

  it('rejects writes through a broken or dangling link pointing outside', async () => {
    const workspace = tempDir('acp-fs-broken-link-')
    const outside = tempDir('acp-fs-broken-out-')
    // Windows file symlinks need Developer Mode or admin rights, so use a
    // directory junction to a missing target there instead.
    const windows = process.platform === 'win32'
    const link = join(workspace, windows ? 'escape' : 'escape.txt')
    const outsideTarget = windows ? join(outside, 'missing-dir') : join(outside, 'created.txt')
    const escaped = windows ? join(outsideTarget, 'created.txt') : outsideTarget
    symlinkSync(outsideTarget, link, windows ? 'junction' : 'file')
    const fs = new AcpWorkspaceFs(workspace)

    await expect(
      fs.write({ path: windows ? join(link, 'created.txt') : link, content: 'x', sessionId: 's' })
    ).rejects.toThrow('Path is outside the session workspace')
    expect(existsSync(escaped)).toBe(false)
  })
})

describe('AcpWorkspaceFs size cap', () => {
  it('allows content at the byte cap and rejects reads or writes past it', async () => {
    const workspace = tempDir('acp-fs-size-')
    const fs = new AcpWorkspaceFs(workspace, { maxBytes: 5 })
    const path = join(workspace, 'cap.txt')

    await expect(fs.write({ path, content: '12345', sessionId: 's' })).resolves.toEqual({})
    await expect(fs.read({ path, sessionId: 's' })).resolves.toEqual({ content: '12345' })
    await expect(fs.write({ path, content: '123456', sessionId: 's' })).rejects.toThrow(
      'File is too large to write through ACP'
    )
    await expect(fs.write({ path, content: 'ééé', sessionId: 's' })).rejects.toThrow(
      'File is too large to write through ACP'
    )

    writeFileSync(join(workspace, 'big.txt'), '123456', 'utf8')
    await expect(fs.read({ path: join(workspace, 'big.txt'), sessionId: 's' })).rejects.toThrow(
      'File is too large to read through ACP'
    )
  })
})


