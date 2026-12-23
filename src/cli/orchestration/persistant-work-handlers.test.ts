import { afterEach, expect, it, vi } from 'vitest'
import type { HandlerContext } from '../dispatch/dispatch'
import { ORCHESTRATION_PERSISTANT_WORK_HANDLERS } from './persistant-work-handlers'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

function context(
  flags: Map<string, string | boolean>,
  call: ReturnType<typeof vi.fn>
): HandlerContext {
  return {
    flags,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handler only calls client.call.
    client: { call } as unknown as HandlerContext['client'],
    cwd: '/',
    json: true
  }
}

it('gets a work record by id without also sending the ambient agent session', async () => {
  vi.stubEnv('ORCA_AGENT_SESSION_ID', 'ambient-session')
  const call = vi.fn().mockResolvedValue({ result: { work: null } })

  await ORCHESTRATION_PERSISTANT_WORK_HANDLERS['orchestration work-get']({
    ...context(new Map([['work-id', 'work:123']]), call),
    json: true
  })

  expect(call).toHaveBeenCalledWith('orchestration.persistant.workGet', { workId: 'work:123' })
})

it('gets the work bound to the current session when no work id is provided', async () => {
  vi.stubEnv('ORCA_AGENT_SESSION_ID', 'ambient-session')
  const call = vi.fn().mockResolvedValue({ result: { work: null } })

  await ORCHESTRATION_PERSISTANT_WORK_HANDLERS['orchestration work-get']({
    ...context(new Map(), call),
    json: true
  })

  expect(call).toHaveBeenCalledWith('orchestration.persistant.workGet', {
    sessionId: 'ambient-session'
  })
})
