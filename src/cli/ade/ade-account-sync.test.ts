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

  it('uses the Claude login in place and lends Codex without its refresh token', async () => {
    await put('.claude/.credentials.json', claudeLogin('one'))
    await put('.codex/auth.json', codexLogin())
    const before = [await get('.claude/.credentials.json'), await get('.codex/auth.json')]

    expect((await sync()).map((result) => result.status)).toEqual(['shared', 'synced'])
    await expect(get(`${ADE_CLAUDE}/.credentials.json`)).rejects.toThrow(/ENOENT/)
    expect(JSON.stringify(await get(ADE_CODEX))).not.toContain('codex-refresh')
    expect([await get('.claude/.credentials.json'), await get('.codex/auth.json')]).toEqual(before)
    if (process.platform !== 'win32') {
      expect((await stat(join(home, ADE_CODEX))).mode & 0o777).toBe(0o600)
    }
    expect((await sync()).map((result) => result.status)).toEqual(['shared', 'unchanged'])
  })

  it('never replaces a Codex login the ADE made itself, nor lends an expired one', async () => {
    await put('.codex/auth.json', codexLogin(Date.now() - HOUR))
    expect((await sync()).map((result) => result.status)).toEqual(['not-signed-in', 'expired'])
    await expect(get(ADE_CODEX)).rejects.toThrow(/ENOENT/)

    await put(ADE_CODEX, codexLogin())
    await put('.codex/auth.json', codexLogin(Date.now() + 2 * HOUR))
    expect((await sync())[1]!.status).toBe('own-login')
    expect(JSON.stringify(await get(ADE_CODEX))).toContain('codex-refresh')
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
