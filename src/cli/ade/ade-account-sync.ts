import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { AdeProfile } from './ade-profile'

type JsonObject = Record<string, unknown>

export type AdeAccountSyncResult = {
  agent: 'claude' | 'codex'
  /** `own-login` means the ADE signed in by itself, so its credentials are left alone. */
  status: 'synced' | 'unchanged' | 'not-signed-in' | 'own-login' | 'expired'
  expiresAt: string | null
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function readJson(path: string): Promise<JsonObject | null> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return null
    }
    throw error
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    // The parser's own message can quote file contents, which here are credentials.
    throw new Error(`${path} is not valid JSON`)
  }
  if (!isObject(value)) {
    throw new Error(`${path} does not hold a JSON object`)
  }
  return value
}

async function writePrivateJson(path: string, value: JsonObject): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    const file = await open(temporary, 'wx', 0o600)
    try {
      await file.writeFile(JSON.stringify(value, null, 2))
    } finally {
      await file.close()
    }
    await rename(temporary, path)
  } finally {
    await rm(temporary, { force: true })
  }
}

function jwtExpiry(token: unknown): number | null {
  if (typeof token !== 'string') {
    return null
  }
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')
    )
    return isObject(payload) && typeof payload.exp === 'number' ? payload.exp * 1000 : null
  } catch {
    return null
  }
}

async function syncLogin(input: {
  agent: AdeAccountSyncResult['agent']
  target: string
  shared: JsonObject | null
  ownLogin: (current: JsonObject) => boolean
  expiry: number | null
}): Promise<AdeAccountSyncResult> {
  const { agent, target, shared, expiry } = input
  const expiresAt = expiry === null ? null : new Date(expiry).toISOString()
  const current = await readJson(target)
  if (current && input.ownLogin(current)) {
    return { agent, status: 'own-login', expiresAt: null }
  }
  if (!shared) {
    return { agent, status: 'not-signed-in', expiresAt: null }
  }
  if (expiry !== null && expiry <= Date.now()) {
    return { agent, status: 'expired', expiresAt }
  }
  if (current && JSON.stringify(current) === JSON.stringify(shared)) {
    return { agent, status: 'unchanged', expiresAt }
  }
  await writePrivateJson(target, shared)
  return { agent, status: 'synced', expiresAt }
}

/** Skip the first-run screens a worker cannot answer; it would wait on them until its start fails. */
async function prepareClaudeStartup(officialDir: string, adeDir: string): Promise<void> {
  const statePath = join(adeDir, '.claude.json')
  const state = (await readJson(statePath)) ?? {}
  if (state.hasCompletedOnboarding !== true) {
    await writePrivateJson(statePath, { ...state, hasCompletedOnboarding: true })
  }
  // This warning is the person's to accept: carry their answer over, never give it for them.
  const consent = 'skipDangerousModePermissionPrompt'
  const official = await readJson(join(officialDir, 'settings.json'))
  if (official?.[consent] !== true) {
    return
  }
  const settingsPath = join(adeDir, 'settings.json')
  const settings = (await readJson(settingsPath)) ?? {}
  if (settings[consent] === undefined) {
    await writePrivateJson(settingsPath, { ...settings, [consent]: true })
  }
}

/**
 * Lend this machine's Claude and Codex logins to the ADE without their refresh tokens. Refreshing
 * rotates that token, so an ADE holding it could sign the official Orca out.
 */
export async function syncAdeAccounts(profile: AdeProfile): Promise<AdeAccountSyncResult[]> {
  const officialClaude = join(profile.homeDir, '.claude')
  const adeClaude = join(profile.providerHomeDir, '.claude')
  const oauth = (await readJson(join(officialClaude, '.credentials.json')))?.claudeAiOauth
  let claudeShared: JsonObject | null = null
  let claudeExpiry: number | null = null
  if (isObject(oauth) && oauth.accessToken) {
    const { refreshToken: _token, refreshTokenExpiresAt: _expiry, ...lent } = oauth
    // Only the login: MCP server tokens in the same file stay with the official profile.
    claudeShared = { claudeAiOauth: lent }
    claudeExpiry = typeof oauth.expiresAt === 'number' ? oauth.expiresAt : null
  }
  const claude = await syncLogin({
    agent: 'claude',
    target: join(adeClaude, '.credentials.json'),
    shared: claudeShared,
    ownLogin: ({ claudeAiOauth }) => isObject(claudeAiOauth) && Boolean(claudeAiOauth.refreshToken),
    expiry: claudeExpiry
  })
  if (claude.status !== 'not-signed-in') {
    await prepareClaudeStartup(officialClaude, adeClaude)
  }

  const auth = await readJson(join(profile.homeDir, '.codex', 'auth.json'))
  const tokens = auth?.tokens
  const signedIn = isObject(tokens) && Boolean(tokens.access_token)
  const codex = await syncLogin({
    agent: 'codex',
    target: join(profile.providerHomeDir, '.codex', 'auth.json'),
    // Codex refuses a login file without this field, so it is emptied rather than removed.
    shared: auth && signedIn ? { ...auth, tokens: { ...tokens, refresh_token: '' } } : null,
    ownLogin: (current) =>
      Boolean(current.OPENAI_API_KEY) ||
      (isObject(current.tokens) && Boolean(current.tokens.refresh_token)),
    expiry: signedIn ? jwtExpiry(tokens.access_token) : null
  })
  return [claude, codex]
}
