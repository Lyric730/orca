import { randomUUID } from 'node:crypto'
import { getManagedOrcadFenceEnvironmentId } from '../../../shared/remote-runtime/ssh/managed-orcad-ssh-owner'
import {
  addEnvironmentFromPairingCode,
  listEnvironments,
  removeEnvironment
} from '../../../shared/remote-runtime/host-store/runtime-environment-store'
import { requireManagedOrcadInfrastructure } from '../../managed-server/lifecycle/orcad-managed-runtime-context'
import { ensureOrcadManagedTunnel } from '../../managed-server/lifecycle/orcad-managed-tunnel'
import type { PersistantAdeConnectDeps } from '../../ssh/host-server/persistant-ade-connect'
import { execCommand } from '../../ssh/remote-exec/remote-exec-command'
import {
  linkRuntimeSshAccess,
  unlinkRuntimeSshAccess
} from '../../ssh/runtime-access/runtime-ssh-access'

export function persistantAdeConnectDeps(userDataPath: string): PersistantAdeConnectDeps {
  return {
    pairedEnvironmentId: async (target) => {
      const id = getManagedOrcadFenceEnvironmentId(target)
      const environment = (await listEnvironments(userDataPath)).find((entry) => entry.id === id)
      return environment?.sshAccess ? environment.id : null
    },
    ensureTunnel: async (environmentId) => {
      await ensureOrcadManagedTunnel(userDataPath, environmentId)
    },
    run: async (target, command) =>
      execCommand(
        await requireManagedOrcadInfrastructure().connectionManager.connect(target),
        command
      ),
    addEnvironment: async (name, pairingCode) =>
      (await addEnvironmentFromPairingCode(userDataPath, { name, pairingCode })).id,
    link: async (input) => {
      await linkRuntimeSshAccess(userDataPath, input)
    },
    discard: async (environmentId) => {
      await unlinkRuntimeSshAccess(
        userDataPath,
        { selector: environmentId, requestId: randomUUID() },
        // Nothing has used this pairing yet, so no transport is open.
        { invalidateTransport: () => {} }
      )
      await removeEnvironment(userDataPath, environmentId)
    }
  }
}
