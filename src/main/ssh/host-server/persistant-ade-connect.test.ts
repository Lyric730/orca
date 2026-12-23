import { describe, expect, it, vi } from 'vitest'
import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import { encodePairingOffer } from '../../../shared/remote-runtime/pairing/pairing'
import { connectPersistantAde, type PersistantAdeConnectDeps } from './persistant-ade-connect'

const target: SshTarget = {
  id: 'ssh-1',
  label: 'server',
  host: 'server.example',
  port: 22,
  username: 'alice'
}

function offer(port: number): string {
  return encodePairingOffer({
    v: 2,
    endpoint: `ws://127.0.0.1:${port}`,
    deviceToken: 'token',
    publicKeyB64: Buffer.alloc(32, 1).toString('base64')
  })
}

function deps(overrides: Partial<PersistantAdeConnectDeps> = {}): PersistantAdeConnectDeps {
  return {
    pairedEnvironmentId: vi.fn(async () => null),
    ensureTunnel: vi.fn(async () => {}),
    run: vi.fn(async () => `motd\n${JSON.stringify({ result: { pairingUrl: offer(6810) } })}`),
    addEnvironment: vi.fn(async () => 'env-1'),
    link: vi.fn(async () => {}),
    discard: vi.fn(async () => {}),
    ...overrides
  }
}

describe('connectPersistantAde', () => {
  it('pairs over the SSH connection, tunnels to the ADE port, then reuses that pairing', async () => {
    const first = deps()
    await expect(connectPersistantAde(target, first)).resolves.toEqual({
      route: 'managed',
      environmentId: 'env-1'
    })
    expect(first.link).toHaveBeenCalledWith(
      expect.objectContaining({ selector: 'env-1', sshTargetId: 'ssh-1', remotePort: 6810 })
    )

    const again = deps({ pairedEnvironmentId: vi.fn(async () => 'env-1') })
    await connectPersistantAde(target, again)
    expect(again.ensureTunnel).toHaveBeenCalledWith('env-1')
    expect(again.run).not.toHaveBeenCalled()
  })

  it('refuses a missing ADE and a link to the official server without saving anything', async () => {
    for (const output of ['ade-missing', offer(6800), 'command not found']) {
      const attempt = deps({ run: vi.fn(async () => output) })
      await expect(connectPersistantAde(target, attempt)).rejects.toThrow(/Persistant ADE/)
      expect(attempt.addEnvironment).not.toHaveBeenCalled()
    }
  })

  it('discards the pairing when its tunnel fails', async () => {
    const attempt = deps({
      link: vi.fn(async () => {
        throw new Error('tunnel failed')
      })
    })
    await expect(connectPersistantAde(target, attempt)).rejects.toThrow('tunnel failed')
    expect(attempt.discard).toHaveBeenCalledWith('env-1')
  })
})
