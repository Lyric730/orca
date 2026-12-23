import { randomUUID } from 'node:crypto'
import { getManagedOrcadFenceEnvironmentId } from '../../../shared/remote-runtime/ssh/managed-orcad-ssh-owner'
import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import { parsePairingCode } from '../../../shared/remote-runtime/pairing/pairing'

/** The server side installs this next to the ADE; it prints a pairing offer for the ADE only. */
export const ADE_PAIR_COMMAND =
  'ade="$HOME/.persistant-ade/bin/persistant-ade"; if [ -x "$ade" ]; then "$ade" ade pair --address 127.0.0.1 --json; else echo ade-missing; fi'

const OFFICIAL_ORCA_PORT = 6800

export type PersistantAdeConnectDeps = {
  /** The paired ADE this target already serves, if its registration still exists. */
  pairedEnvironmentId: (target: SshTarget) => Promise<string | null>
  ensureTunnel: (environmentId: string) => Promise<void>
  run: (target: SshTarget, command: string) => Promise<string>
  addEnvironment: (name: string, pairingUrl: string) => Promise<string>
  /** Release the host and forget a pairing whose tunnel never came up. */
  discard: (environmentId: string) => Promise<void>
  /** Opens the client-owned tunnel and proves the server behind it is the paired one. */
  link: (input: {
    selector: string
    requestId: string
    sshTargetId: string
    remotePort: number
  }) => Promise<void>
}

function pairingFrom(output: string): { url: string; port: number } {
  if (output.includes('ade-missing')) {
    throw new Error('Persistant ADE is not installed on this server.')
  }
  // Login scripts may print before the JSON.
  const url = output.match(/orca:\/\/pair\?[^"\s\\]+/u)?.[0]
  const offer = url ? parsePairingCode(url) : null
  if (!url || !offer) {
    throw new Error('Persistant ADE on this server did not return a pairing link.')
  }
  const port = Number(new URL(offer.endpoint).port)
  if (!Number.isInteger(port) || port < 1 || port === OFFICIAL_ORCA_PORT) {
    throw new Error('The pairing link does not lead to Persistant ADE.')
  }
  return { url, port }
}

/** Connect an SSH host to its ADE. Never installs, updates or contacts the official Orca server. */
export async function connectPersistantAde(
  target: SshTarget,
  deps: PersistantAdeConnectDeps
): Promise<{ route: 'managed'; environmentId: string }> {
  const paired = await deps.pairedEnvironmentId(target)
  if (paired) {
    await deps.ensureTunnel(paired)
    return { route: 'managed', environmentId: paired }
  }
  if (getManagedOrcadFenceEnvironmentId(target)) {
    throw new Error('This host is still held by an earlier server. Remove it and add it again.')
  }
  const { url, port } = pairingFrom(await deps.run(target, ADE_PAIR_COMMAND))
  const environmentId = await deps.addEnvironment(`${target.label} · ADE`, url)
  try {
    await deps.link({
      selector: environmentId,
      requestId: randomUUID(),
      sshTargetId: target.id,
      remotePort: port
    })
  } catch (error) {
    // An unlinked pairing points at this computer's own loopback, so it could never connect.
    await deps.discard(environmentId).catch((cleanup: unknown) => {
      console.warn('[persistant] Could not drop an unfinished ADE pairing:', cleanup)
    })
    throw error
  }
  return { route: 'managed', environmentId }
}
