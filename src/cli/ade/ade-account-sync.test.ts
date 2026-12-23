import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resolveAdeProfile } from './ade-profile'
import { syncAdeAccounts } from './ade-account-sync'

const HOUR = 60 * 60 * 1000
let home: string

async function put(path: string, value: unknown): Promise<void> {
  const target = join(home, path)
  await mkdir(join(target, '..'), { recursive: true })
  await writeFile(target, JSON.stringify(value))
}

async function get(path: string): Promise<unknown> {
  return JSON.parse(await readFile(join(home, path), 'utf8'))
}

function claudeLogin(accessToken: string, expiresAt = Date.now() + HOUR) {
  return {
    claudeAiOauth: { accessToken, refreshToken: 'claude-refresh', expiresAt },
    mcpOAuth: { server: { accessToken: 'mcp-secret' } }
  }
}

function codexLogin(expiresAt = Date.now() + HOUR) {
  const payload = Buffer.from(JSON.stringify({ exp: Math.floor(expiresAt / 1000) }))
  return {
    OPENAI_API_KEY: null,
    tokens: { access_token: `h.${payload.toString('base64url')}.s`, refresh_token: 'codex-refresh' }
  }
}

const ADE_CLAUDE = '.persistant-ade/provider-home/.claude'
const ADE_CODEX = '.persistant-ade/provider-home/.codex/auth.json'
const sync = () => syncAdeAccounts(resolveAdeProfile({ homeDir: home }))

describe('ADE account sync', () => {
  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'ade-account-sync-'))
  })
  afterEach(() => rm(home, { recursive: true, force: true }))

  it('lends logins without any refresh or MCP token, and leaves the originals alone', async () => {
    await put('.claude/.credentials.json', claudeLogin('one'))
    await put('.codex/auth.json', codexLogin())
    const before = [await get('.claude/.credentials.json'), await get('.codex/auth.json')]

    expect((await sync()).map((result) => result.status)).toEqual(['synced', 'synced'])
    const lent = JSON.stringify([
      await get(`${ADE_CLAUDE}/.credentials.json`),
      await get(ADE_CODEX)
    ])
    expect(lent).toContain('"accessToken":"one"')
    expect(lent).not.toMatch(/claude-refresh|codex-refresh|mcp-secret/)
    expect([await get('.claude/.credentials.json'), await get('.codex/auth.json')]).toEqual(before)
    if (process.platform !== 'win32') {
      const { mode } = await stat(join(home, ADE_CLAUDE, '.credentials.json'))
      expect(mode & 0o777).toBe(0o600)
    }

    expect((await sync()).map((result) => result.status)).toEqual(['unchanged', 'unchanged'])
    await put('.claude/.credentials.json', claudeLogin('two'))
    expect((await sync())[0]!.status).toBe('synced')
    expect(await get(`${ADE_CLAUDE}/.credentials.json`)).toMatchObject({
      claudeAiOauth: { accessToken: 'two' }
    })
  })

  it('never replaces a login the ADE made itself, nor lends an expired one', async () => {
    await put('.claude/.credentials.json', claudeLogin('official'))
    await put(`${ADE_CLAUDE}/.credentials.json`, claudeLogin('own'))
    await put('.codex/auth.json', codexLogin(Date.now() - HOUR))
    expect((await sync()).map((result) => result.status)).toEqual(['own-login', 'expired'])
    expect(await get(`${ADE_CLAUDE}/.credentials.json`)).toMatchObject({
      claudeAiOauth: { accessToken: 'own' }
    })
    await expect(get(ADE_CODEX)).rejects.toThrow(/ENOENT/)
  })

  it('carries over the permission warning only when the person accepted it', async () => {
    await put('.claude/.credentials.json', claudeLogin('one'))
    await put(`${ADE_CLAUDE}/settings.json`, { hooks: { Stop: [] } })
    await sync()
    expect(await get(`${ADE_CLAUDE}/.claude.json`)).toEqual({ hasCompletedOnboarding: true })
    expect(await get(`${ADE_CLAUDE}/settings.json`)).toEqual({ hooks: { Stop: [] } })

    await put('.claude/settings.json', { skipDangerousModePermissionPrompt: true, model: 'x' })
    await sync()
    expect(await get(`${ADE_CLAUDE}/settings.json`)).toEqual({
      hooks: { Stop: [] },
      skipDangerousModePermissionPrompt: true
    })
  })

  it('does not quote a damaged credentials file in its error', async () => {
    await mkdir(join(home, '.claude'))
    await writeFile(join(home, '.claude/.credentials.json'), 'secret-token')
    const error = await sync().catch((reason: unknown) => reason)
    expect(String(error)).toMatch(/not valid JSON/)
    expect(String(error)).not.toContain('secret-token')
  })
})
