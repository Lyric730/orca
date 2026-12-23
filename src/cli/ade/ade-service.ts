import { existsSync } from 'node:fs'
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { createConnection } from 'node:net'
import { runProcess, spawnProcess } from '@orca/process-host'
import {
  buildAdeEnvironment,
  resolveAdeProfile,
  isAdePathWithin,
  type AdeProfile,
  type AdeProfileInput
} from './ade-profile'

export type AdeServiceInput = AdeProfileInput & {
  command: string
  /** When set, command is a runtime executable and entry is a direct orcad.js entry point. */
  entry?: string
  systemdUnitDir: string
  memoryMax?: string
  cpuQuota?: string
  tasksMax?: number
  pairing?: boolean
  pairingAddress?: string
}

/**
 * Orca's runtime must be new enough to preserve NUL-delimited SQLite cache
 * keys. Older Node builds truncate those keys while writing the status cache.
 * Keep this check explicit because an ADE runtime is copied from a source
 * package and may otherwise silently bring an incompatible Node binary with it.
 */
export function assertSupportedAdeNodeVersion(versionOutput: string): string {
  const match = /v?(\d+)\.(\d+)\.(\d+)/u.exec(versionOutput.trim())
  if (!match) {
    throw new Error(`Unable to determine ADE runtime Node version from: ${versionOutput}`)
  }
  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3])
  const supported = (major === 24 && minor >= 16) || (major === 26 && minor >= 1)
  if (!supported) {
    throw new Error(
      `ADE runtime requires Node 24.16+ or 26.1+ because older Node versions can corrupt ` +
        `NUL-delimited status keys. Found v${String(major)}.${String(minor)}.${String(patch)}.`
    )
  }
  return `v${String(major)}.${String(minor)}.${String(patch)}`
}

export async function stageAdeRuntime(input: AdeProfileInput & { sourceEntry: string }): Promise<{
  sourceEntry: string
  stagedEntry: string
  stagedNode: string
  runtimeDir: string
  nodeVersion: string
}> {
  const profile = resolveAdeProfile(input)
  const sourceEntry = resolve(input.sourceEntry)
  if (basename(sourceEntry) !== 'orcad.js') {
    throw new Error(`Runtime source must be an orcad.js file, got ${sourceEntry}`)
  }
  const sourceDir = dirname(sourceEntry)
  const sourceRemoteRoot = dirname(sourceDir)
  const runtimeNodeHash = (await readFile(join(sourceDir, '.runtime-node'), 'utf8')).trim()
  if (!/^[a-f0-9]{64}$/u.test(runtimeNodeHash)) {
    throw new Error(`Runtime package has no valid .runtime-node reference: ${sourceDir}`)
  }
  const sourceNodeDir = join(sourceRemoteRoot, 'runtimes', `node-${runtimeNodeHash}`)
  const nodeVersion = await runCapture(join(sourceNodeDir, 'bin', 'node'), ['--version'])
  if (nodeVersion.code !== 0) {
    throw new Error(
      `Unable to execute the ADE runtime Node binary ${join(sourceNodeDir, 'bin', 'node')}: ${nodeVersion.output}`
    )
  }
  const verifiedNodeVersion = assertSupportedAdeNodeVersion(nodeVersion.output)
  // Build beside the live runtime and switch directory names only after every file copied.
  // A failed download or copy must leave the previously working ADE runtime intact.
  const stagingDir = `${profile.runtimeDir}.staging-${randomUUID()}`
  const previousDir = `${profile.runtimeDir}.previous-${randomUUID()}`
  const stagedPackage = join(stagingDir, 'orcad')
  const stagedNode = join(stagingDir, 'runtimes', `node-${runtimeNodeHash}`)
  let movedPrevious = false
  try {
    await rm(stagingDir, { recursive: true, force: true })
    await mkdir(stagingDir, { recursive: true, mode: 0o700 })
    await cp(sourceDir, stagedPackage, { recursive: true, preserveTimestamps: true })
    await cp(sourceNodeDir, stagedNode, { recursive: true, preserveTimestamps: true })
    if (existsSync(profile.runtimeDir)) {
      await rename(profile.runtimeDir, previousDir)
      movedPrevious = true
    }
    await rename(stagingDir, profile.runtimeDir)
    if (movedPrevious) {
      await rm(previousDir, { recursive: true, force: true })
    }
  } catch (error) {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined)
    if (movedPrevious && !existsSync(profile.runtimeDir) && existsSync(previousDir)) {
      await rename(previousDir, profile.runtimeDir).catch(() => undefined)
    }
    throw error
  }
  return {
    sourceEntry,
    stagedEntry: join(profile.runtimeDir, 'orcad', 'orcad.js'),
    stagedNode: join(profile.runtimeDir, 'runtimes', `node-${runtimeNodeHash}`, 'bin', 'node'),
    runtimeDir: profile.runtimeDir,
    nodeVersion: verifiedNodeVersion
  }
}

function systemdQuote(value: string): string {
  const escaped = value.replace(/%/g, '%%')
  return /[\s"'\\;$]/.test(escaped)
    ? `"${escaped.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
    : escaped
}

function assertCommandSeparated(command: string, profile: AdeProfile): void {
  if (!isAbsolute(command)) {
    return
  }
  const resolvedCommand = resolve(command)
  for (const officialRoot of [
    join(profile.homeDir, '.orca'),
    join(profile.homeDir, '.orca-remote')
  ]) {
    if (isAdePathWithin(resolvedCommand, officialRoot)) {
      throw new Error(`command must be outside the official Orca directory ${officialRoot}`)
    }
  }
}

function envLines(profile: AdeProfile): string {
  return Object.entries(buildAdeEnvironment(profile))
    .map(([key, value]) => `Environment=${systemdQuote(`${key}=${value}`)}`)
    .join('\n')
}

export function renderAdeSystemdUnit(input: AdeServiceInput): {
  profile: AdeProfile
  unitPath: string
  content: string
} {
  const profile = resolveAdeProfile(input)
  assertCommandSeparated(input.command, profile)
  if (input.entry && !isAdePathWithin(input.entry, profile.runtimeDir)) {
    throw new Error(
      `runtime-entry must be inside the isolated ADE runtime directory ${profile.runtimeDir}`
    )
  }
  const unitPath = `${input.systemdUnitDir}/${profile.serviceName}`
  const pairingArgs = input.pairing
    ? input.pairingAddress
      ? ['--pairing-address', input.pairingAddress]
      : []
    : ['--no-pairing']
  const args = input.entry
    ? [
        input.command,
        input.entry,
        '--json',
        ...pairingArgs,
        '--port',
        String(profile.port),
        '--bind',
        profile.bind
      ]
    : [
        input.command,
        'serve',
        '--supervise',
        ...pairingArgs,
        '--port',
        String(profile.port),
        '--bind',
        profile.bind,
        '--refuse-public'
      ]
  const content = `[Unit]\nDescription=Persistant ADE isolated Orca runtime\nAfter=network-online.target\nWants=network-online.target\nStartLimitIntervalSec=900\nStartLimitBurst=5\n\n[Service]\nType=simple\nExecStart=${args.map(systemdQuote).join(' ')}\n${envLines(profile)}\nWorkingDirectory=${systemdQuote(profile.rootDir)}\nRestart=on-failure\nRestartSec=10\nTimeoutStopSec=90\nKillMode=process\nNoNewPrivileges=yes\nRestrictSUIDSGID=yes\nLockPersonality=yes\nPrivateTmp=yes\nUMask=0077\nMemoryMax=${input.memoryMax ?? '8G'}\nCPUQuota=${input.cpuQuota ?? '400%'}\nTasksMax=${String(input.tasksMax ?? 1024)}\n\n[Install]\nWantedBy=default.target\n`
  return { profile, unitPath, content }
}

export async function installAdeService(
  input: AdeServiceInput
): Promise<{ unitPath: string; serviceName: string }> {
  const rendered = renderAdeSystemdUnit(input)
  await mkdir(dirname(rendered.unitPath), { recursive: true, mode: 0o700 })
  await mkdir(rendered.profile.rootDir, { recursive: true, mode: 0o700 })
  await writeFile(rendered.unitPath, rendered.content, { mode: 0o600 })
  await run('systemctl', ['--user', 'daemon-reload'])
  // `enable --now` leaves an already-running unit on its old command line after a render update.
  await run('systemctl', ['--user', 'enable', rendered.profile.serviceName])
  await run('systemctl', ['--user', 'restart', rendered.profile.serviceName])
  return { unitPath: rendered.unitPath, serviceName: rendered.profile.serviceName }
}

async function run(command: string, args: string[]): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawnProcess({ program: command, args, stdio: 'inherit' })
    child.once('error', reject)
    child.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} exited ${String(code)}`))
    )
  })
}

async function runCapture(
  command: string,
  args: string[]
): Promise<{ code: number; output: string }> {
  const result = await runProcess({ program: command, args })
  return {
    code: result.code ?? 1,
    output: `${result.stdout}${result.stderr}`.trim()
  }
}

export async function readAdeServiceStatus(unitDir: string): Promise<Record<string, unknown>> {
  const profile = resolveAdeProfile()
  const unitPath = `${unitDir}/${profile.serviceName}`
  const result = await runCapture('systemctl', [
    '--user',
    'show',
    profile.serviceName,
    '--property=ActiveState,SubState,MainPID,FragmentPath'
  ])
  return {
    unitPath,
    serviceName: profile.serviceName,
    installed: existsSync(unitPath),
    active: result.code === 0,
    detail: result.output
  }
}

export type AdeRuntimeIdentity = {
  version?: string
  nodeHash?: string
  nodeVersion?: string
}

export async function readAdeRuntimeIdentity(profile: AdeProfile): Promise<AdeRuntimeIdentity> {
  const readOptional = async (path: string): Promise<string | undefined> => {
    try {
      const value = (await readFile(path, 'utf8')).trim()
      return value || undefined
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
        return undefined
      }
      throw error
    }
  }

  const version = await readOptional(join(profile.runtimeDir, 'orcad', '.version'))
  const nodeHash = await readOptional(join(profile.runtimeDir, 'orcad', '.runtime-node'))
  if (!nodeHash || !/^[a-f0-9]{64}$/u.test(nodeHash)) {
    return { version, nodeHash }
  }

  const nodePath = join(profile.runtimeDir, 'runtimes', `node-${nodeHash}`, 'bin', 'node')
  if (!existsSync(nodePath)) {
    return { version, nodeHash }
  }
  const nodeResult = await runCapture(nodePath, ['--version'])
  if (nodeResult.code !== 0) {
    return { version, nodeHash }
  }
  return { version, nodeHash, nodeVersion: assertSupportedAdeNodeVersion(nodeResult.output) }
}

export async function uninstallAdeService(unitDir: string): Promise<Record<string, unknown>> {
  const profile = resolveAdeProfile()
  const unitPath = `${unitDir}/${profile.serviceName}`
  const stop = await runCapture('systemctl', ['--user', 'disable', '--now', profile.serviceName])
  await rm(unitPath, { force: true })
  await run('systemctl', ['--user', 'daemon-reload'])
  return { removed: true, stopped: stop.code === 0, unitPath, serviceName: profile.serviceName }
}

export async function checkAdePort(
  profile: AdeProfile
): Promise<{ reachable: boolean; detail: string }> {
  return await new Promise((resolve) => {
    const socket = createConnection({ host: profile.bind, port: profile.port })
    const finish = (reachable: boolean, detail: string) => {
      socket.destroy()
      resolve({ reachable, detail })
    }
    socket.once('connect', () =>
      finish(true, `${profile.bind}:${String(profile.port)} accepts TCP connections`)
    )
    socket.once('error', (error) =>
      finish(false, error instanceof Error ? error.message : String(error))
    )
    socket.setTimeout(1500, () => finish(false, 'connection timed out'))
  })
}

export async function readAdeServiceUnit(path: string): Promise<string> {
  return await readFile(path, 'utf8')
}
