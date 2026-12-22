import { stopHelperAfterStart } from './worker-stop'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import type { z } from 'zod'
import { notShared, type RpcContext } from '../../../core'
import { defineOrchestrationMethod } from '../access/orchestration-method-access'
import { startFederatedWorker } from '../../../../orchestration/legacy-remote-home/federated-worker-start'
import { startLocalWorker } from './start/local-worker-start'
import type { WorkerFollowUp } from './follow-up/worker-follow-up-placement'
import { withWorkerStartNext } from '../receipt-next'
import { WorkerStartParams } from '../../../../../../shared/rpc-contract/orchestration/orchestration-worker-start-params'
import { resolveWorkerStartReadinessTimeoutMs } from '../../../../../../shared/orchestration/orchestration-timing-budgets'
import { checkedWorkerOrigin, withCheckedWorkerOrigin } from '../../bots-items-worker-origin'
import { decideStartMode, noteTerminalFallbackOnItem } from './start/worker-chat-lineage'
import { withKeepOpenDefault } from './start/worker-keep-open-default'
import { withTerminalUsage } from './start/worker-start-terminal-usage'
import { snapshotCoordinatorChatPermission } from './start/worker-chat-permission'
import { prepareWorkerQuestionLink } from './start/worker-question-link'
import {
  assertPersistantWorkExists,
  assertPersistantWorkAuthority,
  bindPersistantWorkDispatch,
  resolvePersistantWorkId
} from './start/persistant-work-binding'
import { prepareWorkerStart } from './start/prepare-worker-start'

type WorkerStartContext = Pick<RpcContext, 'runtime' | 'orchestrationMutation' | 'callerScope'> &
  Pick<RpcContext, 'orchestrationCompatibilityEvidence' | 'orchestrationCaller'>

export const ORCHESTRATION_WORKER_START_METHODS = [
  defineOrchestrationMethod({
    name: 'orchestration.workerStart',
    access: {
      kind: 'writes',
      caller: 'from',
      server: 'on',
      targets: {
        task: 'task',
        parent: 'task',
        deps: 'task',
        run: 'run',
        retryOf: 'dispatch',
        terminal: 'worker',
        adoptTaskId: 'task'
      }
    },
    requires: ['accounts'],
    ...notShared('workspace'),
    params: WorkerStartParams,
    handler: async (params, ctx) => startWorker(params, ctx)
  })
]

/** worker-start, and a follow-up sent to a finished worker, which is worker-start run for the sender. */
export async function startWorker(
  startParams: z.infer<typeof WorkerStartParams>,
  ctx: WorkerStartContext,
  startFollowUp?: WorkerFollowUp
): Promise<unknown> {
  const { runtime, orchestrationMutation, orchestrationCaller } = ctx
  const db = runtime.getOrchestrationDb()
  const workId = resolvePersistantWorkId(
    db,
    startParams.workId,
    startParams.retryOf,
    orchestrationCaller && 'sessionId' in orchestrationCaller
      ? orchestrationCaller.sessionId
      : undefined
  )
  assertPersistantWorkExists(db, workId)
  // Resolve an existing task before authority admission. The task spec is the
  // authoritative request text when --task is used, so publication rules cannot
  // be bypassed by omitting --spec on the command line.
  const existingTaskForAuthority = startParams.task ? db.getTask(startParams.task) : undefined
  assertPersistantWorkAuthority(
    db,
    workId,
    [startParams.spec, startParams.taskTitle, existingTaskForAuthority?.spec]
      .filter(Boolean)
      .join('\n'),
    orchestrationCaller && 'sessionId' in orchestrationCaller ? orchestrationCaller.sessionId : null
  )
  if (startParams.origin !== undefined && startParams.on) {
    throw new OrchestrationError(
      'invalid_argument',
      "--item can't be combined with --on: worker-start --item starts workers on this computer, where the item is. No effects were applied.",
      { effectsApplied: false }
    )
  }
  // A permission switch during preflight must not change the choice this start inherits.
  const parentPermission =
    startParams.on || startParams.terminal
      ? undefined
      : snapshotCoordinatorChatPermission(orchestrationCaller)
  const checked =
    startParams.origin !== undefined
      ? await checkedWorkerOrigin(startParams.origin, ctx, startFollowUp?.of)
      : undefined
  const prepared = await prepareWorkerStart(
    withCheckedWorkerOrigin({ ...startParams, workId }, checked),
    ctx,
    startFollowUp
  )
  const { params, followUp, coordinator, bindRun, helperCreator, taskDeps, existingTask, withRun } =
    prepared
  const { linkedParams, withLink } = prepareWorkerQuestionLink(
    db,
    params,
    coordinator,
    followUp?.of
  )
  const { mode, chatLineage } = decideStartMode(runtime, db, params, orchestrationCaller, followUp)
  if (params.on) {
    // Remote workers are terminal-only; carry the mode receipt to explain structured-preference fallback.
    const receipt = await startFederatedWorker({
      params: linkedParams,
      runtime,
      db,
      bindRunId: () => bindRun().run.id,
      task: existingTask,
      taskDeps,
      orchestrationMutation,
      callerSession: orchestrationCaller,
      callerScope: ctx.callerScope
    })
    bindPersistantWorkDispatch(
      runtime.getOrchestrationDb(),
      params.workId,
      receipt,
      orchestrationCaller
    )
    await stopHelperAfterStart(runtime, receipt, orchestrationMutation)
    const placed = receipt && typeof receipt === 'object' ? { ...receipt, mode } : receipt
    return withLink(withRun(withKeepOpenDefault(runtime, params.worktree, placed)))
  }
  const receipt = await startLocalWorker({
    params: {
      ...linkedParams,
      timeoutMs: resolveWorkerStartReadinessTimeoutMs(params.timeoutMs)
    },
    runtime,
    db,
    bindRun: () => bindRun().run,
    taskDeps,
    coordinator,
    callerSession: orchestrationCaller,
    callerScope: ctx.callerScope,
    existingTask,
    orchestrationMutation,
    mode,
    parentPermission,
    chatLineage,
    helperCreator,
    followUp
  })
  bindPersistantWorkDispatch(
    runtime.getOrchestrationDb(),
    params.workId,
    receipt,
    orchestrationCaller
  )
  await stopHelperAfterStart(runtime, receipt, orchestrationMutation)
  const note = { itemUid: checked?.itemUid, chatLineage, terminal: params.terminal }
  void noteTerminalFallbackOnItem(runtime, note, receipt).catch(warnItemNote)
  const next = withKeepOpenDefault(runtime, params.worktree, withWorkerStartNext(receipt))
  const started = withTerminalUsage(runtime, withLink(withRun(next)))
  return checked && started && typeof started === 'object'
    ? { ...started, linkedItem: checked.linkedItem }
    : started
}

export { prepareWorkerStart } from './start/prepare-worker-start'

function warnItemNote(error: unknown): void {
  console.warn('[orchestration] item fallback note failed', error)
}
