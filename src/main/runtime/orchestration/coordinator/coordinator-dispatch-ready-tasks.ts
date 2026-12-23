import type { OrchestrationDb } from '../db/orchestration-db'
import {
  dispatchTaskToWorker,
  listAvailableWorkerTerminals
} from './dispatch/coordinator-task-dispatch'
import { NESTED_WORKER_MAX_DEPTH_DEFAULT } from '../../../../shared/orchestration/workers/nested-worker-depth'
import { sliceAtCodeUnitLimit } from '../../../../shared/text/surrogate-safe-text-slice'
import type { CoordinatorRuntime, WorktreeDrift } from './coordinator-runtime-contract'
import { shouldPausePersistantDispatch } from './persistant-dispatch-policy'

export type CoordinatorDispatchReadyTasksOptions = {
  db: OrchestrationDb
  runtime: CoordinatorRuntime
  coordinatorHandle: string
  worktree?: string
  maxConcurrent: number
  runId: string
  workId: string
  onLog: (message: string) => void
  onPhase: (phase: 'dispatching' | 'monitoring') => void
  onCircuitBroken: (taskId: string) => void
}

export async function dispatchReadyCoordinatorTasks(
  options: CoordinatorDispatchReadyTasksOptions
): Promise<void> {
  options.onPhase('dispatching')
  const readyTasks = options.db.listTasks({ ready: true })
  if (readyTasks.length === 0) {
    return
  }

  if (options.workId) {
    const pendingDecisions = options.db
      .getPersistantWorkEvidence(options.workId)
      .decisions.filter((decision) => decision.status === 'pending').length
    if (shouldPausePersistantDispatch(options.workId, pendingDecisions)) {
      options.onLog(
        `Paused new Persistent dispatches for ${options.workId}: ${pendingDecisions} decision gates are waiting for the person`
      )
      return
    }
  }

  const dispatchedCount = options.db.countTasksWithStatus('dispatched')
  let slotsAvailable = options.maxConcurrent - dispatchedCount
  if (slotsAvailable <= 0) {
    return
  }

  const terminals = await listAvailableWorkerTerminals(
    options.db,
    options.runtime,
    options.coordinatorHandle,
    options.worktree
  )
  if (terminals === null) {
    return
  }
  if (terminals.length === 0 && slotsAvailable > 0) {
    // Create at most one terminal per tick to avoid a spawn burst.
    try {
      const created = await options.runtime.createTerminal(options.worktree, {
        title: `Worker: ${sliceAtCodeUnitLimit(readyTasks[0].spec, 40)}`
      })
      terminals.push(created.handle)
      options.onLog(`Created worker terminal ${created.handle}`)
    } catch (error) {
      options.onLog(`Failed to create terminal: ${String(error)}`)
      return
    }
  }

  // Use one fetched base snapshot for every dispatch in the tick.
  const baseDrift: WorktreeDrift = options.worktree
    ? await options.runtime.probeWorktreeDrift(options.worktree).catch((error) => {
        options.onLog(`probeWorktreeDrift failed for ${options.worktree}: ${error}`)
        return null
      })
    : null

  for (const task of readyTasks) {
    if (slotsAvailable <= 0 || terminals.length === 0) {
      break
    }

    const targetHandle = terminals.shift()!
    slotsAvailable--

    try {
      const result = await dispatchTaskToWorker({
        db: options.db,
        runtime: options.runtime,
        task,
        targetHandle,
        baseDrift,
        coordinatorHandle: options.coordinatorHandle,
        worktree: options.worktree,
        nestedWorkerMaxDepth:
          options.runtime.getNestedWorkerMaxDepth?.() ?? NESTED_WORKER_MAX_DEPTH_DEFAULT,
        onLog: options.onLog,
        onCircuitBroken: options.onCircuitBroken,
        starter: options.db.getCoordinatorRun(options.runId)?.starter_person ?? null,
        workId: options.workId
      })
      if (result === 'stale-base-refused') {
        terminals.unshift(targetHandle)
        slotsAvailable++
      } else {
        options.onPhase('monitoring')
      }
    } catch (error) {
      options.onLog(`Failed to dispatch task ${task.id}: ${String(error)}`)
    }
  }
}
