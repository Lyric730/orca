import { afterEach, describe, expect, it } from 'vitest'
import { createOrchestrationRpcHarness } from './rpc-test-harness'

describe('Persistent Work management RPC', () => {
  const harness = createOrchestrationRpcHarness()

  afterEach(() => {
    harness.cleanup()
  })

  it('resolves a board decision only when it belongs to the supplied run', async () => {
    const state = harness.setup()
    const work = state.db.createPersistantWork({
      project: null,
      title: 'Decision smoke',
      objective: 'Verify the management answer path',
      acceptance: '',
      authority: '',
      state: 'active',
      ownerDispatchId: null
    })
    const task = state.db.createTask({ spec: 'Choose an option' })
    const dispatch = state.db.createDispatchContext({
      taskId: task.id,
      assigneeHandle: 'term_worker',
      creator: { kind: 'system' },
      maxDepth: 1
    })
    state.db.linkPersistantWorkDispatch(work.id, dispatch.id)
    const gate = state.db.createGate({
      taskId: task.id,
      question: 'Keep the change?',
      options: ['Keep', 'Drop']
    })

    await expect(
      harness.call(
        'orchestration.persistant.workResolveDecision',
        { id: gate.id, run: 'run_wrong', resolution: 'Keep' },
        state.ctx
      )
    ).rejects.toThrow(/Decision not found in run/)

    await expect(
      harness.call(
        'orchestration.persistant.workResolveDecision',
        { id: gate.id, run: state.activeRunId!, resolution: 'Keep' },
        state.ctx
      )
    ).resolves.toMatchObject({ gate: { id: gate.id, status: 'resolved', resolution: 'Keep' } })
  })
})
