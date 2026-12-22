import { describe, expect, it, vi } from 'vitest'
import type { HandlerContext } from '../dispatch/dispatch'

const state = vi.hoisted(
  (): {
    observed: Record<string, string | undefined> | null
    staged: ReturnType<typeof vi.fn>
    installed: ReturnType<typeof vi.fn>
    rendered: ReturnType<typeof vi.fn>
  } => ({
    observed: null,
    staged: vi.fn(async (input: Record<string, unknown>) => input),
    installed: vi.fn(async () => ({
      unitPath: '/home/alice/.config/systemd/user/persistant-ade.service',
      serviceName: 'persistant-ade.service'
    })),
    rendered: vi.fn(() => ({
      profile: { homeDir: '/home/alice' },
      unitPath: '/home/alice/.config/systemd/user/persistant-ade.service',
      content: 'unit'
    }))
  })
)

// The ADE handlers exercised here only inspect flags and environment. They never call the RPC client.
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the client is intentionally unused in these handler unit tests.
const TEST_CLIENT = {} as HandlerContext['client']

vi.mock('../accounts/account.js', () => ({
  ACCOUNT_HANDLERS: {
    'account list': async () => {
      state.observed = {
        ORCA_USER_DATA_PATH: process.env.ORCA_USER_DATA_PATH,
        CODEX_HOME: process.env.CODEX_HOME,
        CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR,
        PERSISTANT_ADE_ROOT: process.env.PERSISTANT_ADE_ROOT
      }
    }
  }
}))

vi.mock('./ade-service', () => ({
  checkAdePort: vi.fn(),
  installAdeService: state.installed,
  readAdeRuntimeIdentity: vi.fn(),
  readAdeServiceStatus: vi.fn(),
  renderAdeSystemdUnit: state.rendered,
  stageAdeRuntime: state.staged,
  uninstallAdeService: vi.fn()
}))

import { ADE_HANDLERS } from './ade'

describe('Persistant ADE command environment delegation', () => {
  it('isolates account commands and restores the caller environment', async () => {
    const previous = process.env.ORCA_USER_DATA_PATH
    process.env.ORCA_USER_DATA_PATH = '/caller/orca'
    try {
      await ADE_HANDLERS['ade account list']({
        flags: new Map([['root', '/tmp/persistant-ade-test']]),
        client: TEST_CLIENT,
        cwd: '/tmp',
        json: true
      })
      expect(state.observed).toEqual({
        ORCA_USER_DATA_PATH: '/tmp/persistant-ade-test/data',
        CODEX_HOME: '/tmp/persistant-ade-test/provider-home/.codex',
        CLAUDE_CONFIG_DIR: '/tmp/persistant-ade-test/provider-home/.claude',
        PERSISTANT_ADE_ROOT: '/tmp/persistant-ade-test'
      })
      expect(process.env.ORCA_USER_DATA_PATH).toBe('/caller/orca')
    } finally {
      if (previous === undefined) {
        delete process.env.ORCA_USER_DATA_PATH
      } else {
        process.env.ORCA_USER_DATA_PATH = previous
      }
    }
  })

  it('keeps the saved ADE root after HOME switches to provider-home', async () => {
    const previous = {
      HOME: process.env.HOME,
      PERSISTANT_ADE_HOME: process.env.PERSISTANT_ADE_HOME,
      PERSISTANT_ADE_ROOT: process.env.PERSISTANT_ADE_ROOT
    }
    process.env.HOME = '/home/alice/.persistant-ade/provider-home'
    process.env.PERSISTANT_ADE_HOME = '/home/alice'
    process.env.PERSISTANT_ADE_ROOT = '/home/alice/.persistant-ade'
    try {
      await ADE_HANDLERS['ade runtime stage']({
        flags: new Map([['source', '/tmp/orcad.js']]),
        client: TEST_CLIENT,
        cwd: '/tmp',
        json: true
      })
      expect(state.staged).toHaveBeenCalledWith(
        expect.objectContaining({
          homeDir: '/home/alice',
          rootDir: '/home/alice/.persistant-ade',
          runtimeDir: '/home/alice/.persistant-ade/runtime',
          sourceEntry: '/tmp/orcad.js'
        })
      )
    } finally {
      for (const [name, value] of Object.entries(previous)) {
        if (value === undefined) {
          delete process.env[name]
        } else {
          process.env[name] = value
        }
      }
      state.staged.mockClear()
    }
  })

  it('keeps the systemd unit under the saved home after HOME switches', async () => {
    const previous = {
      HOME: process.env.HOME,
      PERSISTANT_ADE_HOME: process.env.PERSISTANT_ADE_HOME,
      PERSISTANT_ADE_ROOT: process.env.PERSISTANT_ADE_ROOT
    }
    process.env.HOME = '/home/alice/.persistant-ade/provider-home'
    process.env.PERSISTANT_ADE_HOME = '/home/alice'
    process.env.PERSISTANT_ADE_ROOT = '/home/alice/.persistant-ade'
    try {
      await ADE_HANDLERS['ade service render']({
        flags: new Map(),
        client: TEST_CLIENT,
        cwd: '/tmp',
        json: true
      })
      expect(state.rendered).toHaveBeenCalledWith(
        expect.objectContaining({
          systemdUnitDir: '/home/alice/.config/systemd/user'
        })
      )
    } finally {
      for (const [name, value] of Object.entries(previous)) {
        if (value === undefined) {
          delete process.env[name]
        } else {
          process.env[name] = value
        }
      }
      state.rendered.mockClear()
    }
  })

  it('stages the runtime automatically when service install receives --source', async () => {
    state.staged.mockResolvedValueOnce({
      sourceEntry: '/tmp/orcad.js',
      stagedEntry: '/home/alice/.persistant-ade/runtime/orcad/orcad.js',
      stagedNode: '/home/alice/.persistant-ade/runtime/runtimes/node/bin/node',
      runtimeDir: '/home/alice/.persistant-ade/runtime'
    })
    try {
      await ADE_HANDLERS['ade service install']({
        flags: new Map<string, string | boolean>([
          ['source', '/tmp/orcad.js'],
          ['pairing', true]
        ]),
        client: TEST_CLIENT,
        cwd: '/tmp',
        json: true
      })
      expect(state.staged).toHaveBeenCalledWith(
        expect.objectContaining({ sourceEntry: '/tmp/orcad.js' })
      )
      expect(state.rendered).toHaveBeenCalledWith(
        expect.objectContaining({
          command: '/home/alice/.persistant-ade/runtime/runtimes/node/bin/node',
          entry: '/home/alice/.persistant-ade/runtime/orcad/orcad.js'
        })
      )
      expect(state.installed).toHaveBeenCalledWith(
        expect.objectContaining({
          command: '/home/alice/.persistant-ade/runtime/runtimes/node/bin/node',
          entry: '/home/alice/.persistant-ade/runtime/orcad/orcad.js'
        })
      )
    } finally {
      state.staged.mockClear()
      state.rendered.mockClear()
      state.installed.mockClear()
    }
  })

  it('rejects mixing automatic staging with manual runtime paths', async () => {
    await expect(
      ADE_HANDLERS['ade service install']({
        flags: new Map<string, string | boolean>([
          ['source', '/tmp/orcad.js'],
          ['command', '/tmp/node']
        ]),
        client: TEST_CLIENT,
        cwd: '/tmp',
        json: true
      })
    ).rejects.toThrow(/Use --source by itself/)
  })
})
