import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  assertSupportedAdeNodeVersion,
  readAdeRuntimeIdentity,
  renderAdeSystemdUnit,
  stageAdeRuntime
} from './ade-service'

const RUNTIME_NODE_HASH = 'a'.repeat(64)

async function createFakeRuntime(root: string, version: string): Promise<string> {
  const sourceRemoteRoot = join(root, 'remote')
  const sourceDir = join(sourceRemoteRoot, 'orcad')
  const nodeDir = join(sourceRemoteRoot, 'runtimes', `node-${RUNTIME_NODE_HASH}`, 'bin')
  await mkdir(sourceDir, { recursive: true })
  await mkdir(nodeDir, { recursive: true })
  await writeFile(join(sourceDir, 'orcad.js'), '// test runtime\n')
  await writeFile(join(sourceDir, '.runtime-node'), `${RUNTIME_NODE_HASH}\n`)
  const nodePath = join(nodeDir, 'node')
  await writeFile(nodePath, `#!/bin/sh\nprintf '%s\\n' '${version}'\n`)
  await chmod(nodePath, 0o755)
  return join(sourceDir, 'orcad.js')
}

describe('Persistant ADE service unit', () => {
  it('accepts the Node versions that preserve ADE status cache keys', () => {
    expect(assertSupportedAdeNodeVersion('v24.16.0')).toBe('v24.16.0')
    expect(assertSupportedAdeNodeVersion('v24.22.3\n')).toBe('v24.22.3')
    expect(assertSupportedAdeNodeVersion('v26.1.0')).toBe('v26.1.0')
  })

  it('rejects runtimes known to truncate NUL-delimited status keys', () => {
    expect(() => assertSupportedAdeNodeVersion('v22.22.3')).toThrow(/requires Node 24\.16\+/)
    expect(() => assertSupportedAdeNodeVersion('v24.13.0')).toThrow(/Found v24\.13\.0/)
    expect(() => assertSupportedAdeNodeVersion('v27.0.0')).toThrow(/Found v27\.0\.0/)
    expect(() => assertSupportedAdeNodeVersion('not-a-version')).toThrow(/Unable to determine/)
  })

  it('stages a compatible runtime and reports the verified Node version', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'persistant-ade-stage-'))
    try {
      const sourceEntry = await createFakeRuntime(tempRoot, 'v24.22.3')
      const staged = await stageAdeRuntime({
        homeDir: join(tempRoot, 'home'),
        rootDir: join(tempRoot, 'home', '.persistant-ade'),
        sourceEntry
      })
      expect(staged.nodeVersion).toBe('v24.22.3')
      expect(await readFile(staged.stagedEntry, 'utf8')).toContain('test runtime')
      expect(await readFile(staged.stagedNode, 'utf8')).toContain('v24.22.3')
      expect(
        await readAdeRuntimeIdentity({
          homeDir: join(tempRoot, 'home'),
          rootDir: join(tempRoot, 'home', '.persistant-ade'),
          dataDir: join(tempRoot, 'home', '.persistant-ade', 'data'),
          runtimeDir: staged.runtimeDir,
          providerHomeDir: join(tempRoot, 'home', '.persistant-ade', 'provider-home'),
          port: 6810,
          bind: '127.0.0.1',
          serviceName: 'persistant-ade.service',
          instanceId: 'persistant-ade'
        })
      ).toEqual({
        nodeHash: RUNTIME_NODE_HASH,
        nodeVersion: 'v24.22.3'
      })
    } finally {
      await rm(tempRoot, { recursive: true, force: true })
    }
  })

  it('rejects an incompatible runtime before removing existing staged files', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'persistant-ade-stage-'))
    try {
      const sourceEntry = await createFakeRuntime(tempRoot, 'v24.13.0')
      const runtimeDir = join(tempRoot, 'home', '.persistant-ade', 'runtime')
      const sentinel = join(runtimeDir, 'keep-me')
      await mkdir(runtimeDir, { recursive: true })
      await writeFile(sentinel, 'existing runtime')
      await expect(
        stageAdeRuntime({
          homeDir: join(tempRoot, 'home'),
          rootDir: join(tempRoot, 'home', '.persistant-ade'),
          sourceEntry
        })
      ).rejects.toThrow(/requires Node 24\.16\+/)
      expect(await readFile(sentinel, 'utf8')).toBe('existing runtime')
    } finally {
      await rm(tempRoot, { recursive: true, force: true })
    }
  })

  it('renders a separate supervised service with resource limits', () => {
    const rendered = renderAdeSystemdUnit({
      homeDir: '/home/alice',
      systemdUnitDir: '/home/alice/.config/systemd/user',
      command: '/opt/orca/orca',
      port: 6810
    })
    expect(rendered.unitPath).toBe('/home/alice/.config/systemd/user/persistant-ade.service')
    expect(rendered.content).toContain(
      'ExecStart=/opt/orca/orca serve --supervise --no-pairing --port 6810 --bind 127.0.0.1 --refuse-public'
    )
    expect(rendered.content).toContain('ORCA_USER_DATA=/home/alice/.persistant-ade/data')
    expect(rendered.content).toContain(
      'CODEX_HOME=/home/alice/.persistant-ade/provider-home/.codex'
    )
    expect(rendered.content).toContain('CLAUDE_SECURESTORAGE_CONFIG_DIR=/home/alice/.claude')
    expect(rendered.content).toContain('MemoryMax=8G')
    expect(rendered.content).toContain('TasksMax=1024')
  })

  it('renders direct orcad mode for a headless Linux server', () => {
    const rendered = renderAdeSystemdUnit({
      homeDir: '/home/alice',
      systemdUnitDir: '/home/alice/.config/systemd/user',
      command: '/home/alice/.persistant-ade/runtime/runtimes/node-a/bin/node',
      entry: '/home/alice/.persistant-ade/runtime/orcad/orcad.js'
    })
    expect(rendered.content).toContain(
      'ExecStart=/home/alice/.persistant-ade/runtime/runtimes/node-a/bin/node /home/alice/.persistant-ade/runtime/orcad/orcad.js --json --no-pairing --port 6810 --bind 127.0.0.1'
    )
    expect(rendered.content).not.toContain(' serve --supervise')
  })

  it('enables pairing only when explicitly requested', () => {
    const rendered = renderAdeSystemdUnit({
      homeDir: '/home/alice',
      systemdUnitDir: '/home/alice/.config/systemd/user',
      command: '/home/alice/.persistant-ade/runtime/runtimes/node-a/bin/node',
      entry: '/home/alice/.persistant-ade/runtime/orcad/orcad.js',
      pairing: true,
      pairingAddress: '127.0.0.1'
    })
    expect(rendered.content).toContain('--pairing-address 127.0.0.1')
    expect(rendered.content).not.toContain('--no-pairing')
  })

  it('rejects a command sourced from an official Orca runtime', () => {
    expect(() =>
      renderAdeSystemdUnit({
        homeDir: '/home/alice',
        systemdUnitDir: '/home/alice/.config/systemd/user',
        command: '/home/alice/.orca-remote/runtimes/node/bin/node',
        entry: '/home/alice/.persistant-ade/runtime/orcad/orcad.js'
      })
    ).toThrow(/official Orca directory/)
  })
})
