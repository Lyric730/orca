import * as z from 'zod'
import { bindDeferredRpcOperation, defineRpcOperation } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

const workState = z.enum([
  'proposed',
  'active',
  'blocked',
  'review',
  'completed',
  'failed',
  'paused',
  'archived'
])

const workSchema = z.looseObject({
  id: z.string(),
  project: z.string().nullable(),
  title: z.string(),
  objective: z.string(),
  acceptance: z.string(),
  authority: z.string(),
  state: workState,
  ownerDispatchId: z.string().nullable(),
  revision: z.number().int(),
  createdAt: z.number(),
  updatedAt: z.number()
})

const evidenceSchema = z.object({
  tasks: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      title: z.string().nullable(),
      result: z.string().nullable()
    })
  ),
  dispatches: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      taskId: z.string().nullable(),
      assignee: z.string().nullable(),
      sessionId: z.string().nullable()
    })
  ),
  decisions: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      question: z.string(),
      resolution: z.string().nullable()
    })
  ),
  authorityEvents: z.array(
    z.object({
      id: z.string(),
      action: z.string(),
      reason: z.string(),
      requestedBy: z.string().nullable(),
      createdAt: z.number()
    })
  )
})

const boardItemSchema = z.object({
  work: workSchema,
  group: z.enum(['needs-you', 'running', 'done']),
  sessionIds: z.array(z.string()),
  workers: z.object({ total: z.number(), running: z.number(), failed: z.number() }),
  progress: z.object({ text: z.string(), at: z.number() }).nullable(),
  decisions: z.array(
    z.object({
      id: z.string(),
      runId: z.string(),
      question: z.string(),
      options: z.array(z.string())
    })
  ),
  evidence: evidenceSchema,
  lastActivityAt: z.number()
})

const summarySchema = z.object({
  generatedAt: z.number(),
  total: z.number(),
  running: z.number(),
  needsYou: z.number(),
  blocked: z.number(),
  failed: z.number(),
  completed: z.number(),
  stale: z.number(),
  topAttention: z.array(
    z.object({
      workId: z.string(),
      title: z.string(),
      reason: z.enum(['decision', 'failed', 'blocked', 'stale']),
      lastActivityAt: z.number()
    })
  )
})

const knowledgeSchema = z.looseObject({
  id: z.string(),
  scope: z.enum(['shared', 'project']),
  project: z.string().nullable(),
  kind: z.enum(['preference', 'rule', 'lesson', 'decision']),
  title: z.string(),
  body: z.string(),
  source: z.string().nullable(),
  revision: z.number().int(),
  createdAt: z.number(),
  updatedAt: z.number(),
  archivedAt: z.number().nullable()
})

export type PersistantWorkBoardItem = z.output<typeof boardItemSchema>
export type PersistantWork = z.output<typeof workSchema>
export type PersistantKnowledge = z.output<typeof knowledgeSchema>
export type PersistantWorkSummary = z.output<typeof summarySchema>

export const persistantWorkBoardRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'persistant.mobile-work-board',
    method: 'orchestration.persistant.workBoard',
    acceptance: 'require-result-or-throw',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'persistant-work-board',
      z.object({ items: z.array(boardItemSchema), summary: summarySchema })
    )
  })
)

export const persistantWorkCreateWrite = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'persistant.mobile-work-create',
    method: 'orchestration.persistant.workCreate',
    acceptance: 'require-result-or-throw',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('persistant-work', z.object({ work: workSchema }))
  })
)

export const persistantWorkUpdateWrite = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'persistant.mobile-work-update',
    method: 'orchestration.persistant.workUpdate',
    acceptance: 'require-result-or-throw',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('persistant-work', z.object({ work: workSchema }))
  })
)

export const persistantWorkResolveDecisionWrite = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'persistant.mobile-work-resolve-decision',
    method: 'orchestration.persistant.workResolveDecision',
    acceptance: 'require-result-or-throw',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('persistant-gate', z.object({ gate: z.looseObject({ id: z.string() }) }))
  })
)

export const persistantKnowledgeListRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'persistant.mobile-knowledge-list',
    method: 'orchestration.persistant.knowledgeList',
    acceptance: 'require-result-or-throw',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'persistant-knowledge',
      z.object({ knowledge: z.array(knowledgeSchema) })
    )
  })
)

export const persistantKnowledgeCreateWrite = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'persistant.mobile-knowledge-create',
    method: 'orchestration.persistant.knowledgeCreate',
    acceptance: 'require-result-or-throw',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('persistant-knowledge', z.object({ knowledge: knowledgeSchema }))
  })
)

export const persistantKnowledgeArchiveWrite = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'persistant.mobile-knowledge-archive',
    method: 'orchestration.persistant.knowledgeArchive',
    acceptance: 'require-result-or-throw',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('persistant-knowledge', z.object({ knowledge: knowledgeSchema }))
  })
)
