import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View
} from 'react-native'
import { Archive, ChevronLeft, Plus, RefreshCw } from 'lucide-react-native'
import { useLocalSearchParams } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { useThemedStyles } from '../theme/themed-styles'
import { NavBar } from '../components/nav-bar/NavBar'
import { NavBarButton } from '../components/nav-bar/NavBarButton'
import { useRouteHandoff } from '../navigation/route-handoff'
import { useHostClient } from '../transport/connection/host-client-hooks'
import {
  persistantKnowledgeArchiveWrite,
  persistantKnowledgeCreateWrite,
  persistantKnowledgeListRead,
  persistantWorkBoardRead,
  persistantWorkCreateWrite,
  persistantWorkUpdateWrite,
  persistantWorkResolveDecisionWrite,
  type PersistantKnowledge,
  type PersistantWork,
  type PersistantWorkBoardItem,
  type PersistantWorkSummary
} from './persistant-work-operations'
import { firstParam } from '../navigation/route-param-reader'
import { persistantWorkStylesSheet } from './persistant-work-styles'
import { PersistantWorkCard } from './PersistantWorkCard'

type Board = { items: PersistantWorkBoardItem[]; summary: PersistantWorkSummary }
type Tab = 'work' | 'knowledge'

export function PersistantWorkScreen() {
  const params = useLocalSearchParams<{ hostId?: string | string[] }>()
  const hostId = firstParam(params.hostId)
  const { client, state: connectionState } = useHostClient(hostId)
  const router = useRouteHandoff()
  const insets = useSafeAreaInsets()
  const colors = useMobileColors()
  const styles = useThemedStyles(persistantWorkStylesSheet)
  const t = useMobileTranslation()
  const [tab, setTab] = useState<Tab>('work')
  const [board, setBoard] = useState<Board | null>(null)
  const [knowledge, setKnowledge] = useState<PersistantKnowledge[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [showKnowledgeCreate, setShowKnowledgeCreate] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newObjective, setNewObjective] = useState('')
  const [newKnowledgeTitle, setNewKnowledgeTitle] = useState('')
  const [newKnowledgeBody, setNewKnowledgeBody] = useState('')

  const read = useCallback(
    async (showSpinner: boolean) => {
      if (!client || connectionState !== 'connected') {
        if (showSpinner) {
          setLoading(false)
        }
        return
      }
      if (showSpinner) {
        setLoading(true)
      }
      setError(null)
      try {
        const [boardReply, knowledgeReply] = await Promise.all([
          persistantWorkBoardRead
            .request(client, {})
            .then((response) => persistantWorkBoardRead.interpret(response)),
          persistantKnowledgeListRead
            .request(client, {})
            .then((response) => persistantKnowledgeListRead.interpret(response))
        ])
        setBoard(boardReply)
        setKnowledge(knowledgeReply.knowledge)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [client, connectionState]
  )

  useEffect(() => {
    void read(true)
  }, [read])

  const refresh = useCallback(() => {
    setRefreshing(true)
    void read(false)
  }, [read])

  const updateState = useCallback(
    async (work: PersistantWork, next: PersistantWork['state']) => {
      if (!client || busyId !== null) {
        return
      }
      setBusyId(work.id)
      try {
        const response = await persistantWorkUpdateWrite.request(client, {
          workId: work.id,
          expectedRevision: work.revision,
          state: next
        })
        persistantWorkUpdateWrite.interpret(response)
        await read(false)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setBusyId(null)
      }
    },
    [busyId, client, read]
  )

  const createWork = useCallback(async () => {
    if (!client || !newTitle.trim() || busyId !== null) {
      return
    }
    setBusyId('create-work')
    try {
      const response = await persistantWorkCreateWrite.request(client, {
        title: newTitle.trim(),
        objective: newObjective.trim() || undefined
      })
      persistantWorkCreateWrite.interpret(response)
      setNewTitle('')
      setNewObjective('')
      setShowCreate(false)
      await read(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusyId(null)
    }
  }, [busyId, client, newObjective, newTitle, read])

  const createKnowledge = useCallback(async () => {
    if (!client || !newKnowledgeTitle.trim() || !newKnowledgeBody.trim() || busyId !== null) {
      return
    }
    setBusyId('create-knowledge')
    try {
      const response = await persistantKnowledgeCreateWrite.request(client, {
        scope: 'shared',
        kind: 'lesson',
        title: newKnowledgeTitle.trim(),
        body: newKnowledgeBody.trim()
      })
      persistantKnowledgeCreateWrite.interpret(response)
      setNewKnowledgeTitle('')
      setNewKnowledgeBody('')
      setShowKnowledgeCreate(false)
      await read(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusyId(null)
    }
  }, [busyId, client, newKnowledgeBody, newKnowledgeTitle, read])

  const archiveKnowledge = useCallback(
    async (entry: PersistantKnowledge) => {
      if (!client || busyId !== null) {
        return
      }
      setBusyId(entry.id)
      try {
        const response = await persistantKnowledgeArchiveWrite.request(client, {
          id: entry.id,
          expectedRevision: entry.revision
        })
        persistantKnowledgeArchiveWrite.interpret(response)
        await read(false)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setBusyId(null)
      }
    },
    [busyId, client, read]
  )

  const resolveDecision = useCallback(
    async (decision: PersistantWorkBoardItem['decisions'][number], resolution: string) => {
      if (!client || busyId !== null) {
        return
      }
      setBusyId(decision.id)
      try {
        const response = await persistantWorkResolveDecisionWrite.request(client, {
          id: decision.id,
          run: decision.runId,
          resolution
        })
        persistantWorkResolveDecisionWrite.interpret(response)
        await read(false)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setBusyId(null)
      }
    },
    [busyId, client, read]
  )

  const groups = useMemo(
    () =>
      board
        ? ([
            ['needs-you', t('persistant.needsYou', 'Needs you')],
            ['running', t('persistant.groupRunning', 'Running')],
            ['done', t('persistant.done', 'Done')]
          ] as const)
        : [],
    [board, t]
  )

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <NavBar
        grouped
        leading={
          <NavBarButton
            icon={ChevronLeft}
            accessibilityLabel={t('persistant.back', 'Back')}
            onPress={() => router.back()}
          />
        }
        title={t('persistant.title', 'Persistent Work')}
        subtitle={connectionState === 'connected' ? undefined : t('persistant.offline', 'Offline')}
        trailing={
          <NavBarButton
            icon={RefreshCw}
            accessibilityLabel={t('persistant.refresh', 'Refresh')}
            onPress={refresh}
          />
        }
      />
      <View style={styles.tabs}>
        <Pressable
          style={[styles.tab, tab === 'work' && styles.tabSelected]}
          onPress={() => setTab('work')}
        >
          <Text style={[styles.tabText, tab === 'work' && styles.tabTextSelected]}>
            {t('persistant.work', 'Work')}
          </Text>
        </Pressable>
        <Pressable
          style={[styles.tab, tab === 'knowledge' && styles.tabSelected]}
          onPress={() => setTab('knowledge')}
        >
          <Text style={[styles.tabText, tab === 'knowledge' && styles.tabTextSelected]}>
            {t('persistant.knowledge', 'Knowledge')}
          </Text>
        </Pressable>
      </View>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={colors.textSecondary}
          />
        }
      >
        {loading ? <ActivityIndicator color={colors.accentBlue} style={styles.loading} /> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {tab === 'work' ? (
          <>
            {board ? (
              <View style={styles.summary}>
                <Text style={styles.summaryTitle}>
                  {t('persistant.summary', 'Management summary')}
                </Text>
                <Text style={styles.summaryText}>
                  {board.summary.needsYou} {t('persistant.needAttention', 'need attention')} ·{' '}
                  {board.summary.running} {t('persistant.summaryRunning', 'running')} ·{' '}
                  {board.summary.completed} {t('persistant.completed', 'completed')}
                </Text>
              </View>
            ) : null}
            <Pressable
              style={styles.primaryButton}
              onPress={() => setShowCreate((value) => !value)}
            >
              <Plus size={18} color={colors.onCreateActionFill} />
              <Text style={styles.primaryButtonText}>{t('persistant.newWork', 'New work')}</Text>
            </Pressable>
            {showCreate ? (
              <View style={styles.form}>
                <TextInput
                  style={styles.input}
                  value={newTitle}
                  onChangeText={setNewTitle}
                  placeholder={t('persistant.workTitle', 'Work title')}
                  placeholderTextColor={colors.textMuted}
                />
                <TextInput
                  style={[styles.input, styles.multiline]}
                  value={newObjective}
                  onChangeText={setNewObjective}
                  placeholder={t('persistant.workObjective', 'Objective (optional)')}
                  placeholderTextColor={colors.textMuted}
                  multiline
                />
                <Pressable style={styles.secondaryButton} onPress={() => void createWork()}>
                  <Text style={styles.secondaryButtonText}>{t('persistant.create', 'Create')}</Text>
                </Pressable>
              </View>
            ) : null}
            {groups.map(([group, label]) => {
              const rows = board?.items.filter((item) => item.group === group) ?? []
              if (rows.length === 0) {
                return null
              }
              return (
                <View key={group} style={styles.group}>
                  <Text style={styles.groupTitle}>{label}</Text>
                  {rows.map((item) => (
                    <PersistantWorkCard
                      key={item.work.id}
                      item={item}
                      busy={busyId === item.work.id}
                      onUpdate={updateState}
                      onResolveDecision={resolveDecision}
                    />
                  ))}
                </View>
              )
            })}
            {!loading && board?.items.length === 0 ? (
              <Text style={styles.empty}>{t('persistant.noWork', 'No work yet.')}</Text>
            ) : null}
          </>
        ) : (
          <>
            <Pressable
              style={styles.primaryButton}
              onPress={() => setShowKnowledgeCreate((value) => !value)}
            >
              <Plus size={18} color={colors.onCreateActionFill} />
              <Text style={styles.primaryButtonText}>
                {t('persistant.newKnowledge', 'New knowledge')}
              </Text>
            </Pressable>
            {showKnowledgeCreate ? (
              <View style={styles.form}>
                <TextInput
                  style={styles.input}
                  value={newKnowledgeTitle}
                  onChangeText={setNewKnowledgeTitle}
                  placeholder={t('persistant.knowledgeTitle', 'Knowledge title')}
                  placeholderTextColor={colors.textMuted}
                />
                <TextInput
                  style={[styles.input, styles.multiline]}
                  value={newKnowledgeBody}
                  onChangeText={setNewKnowledgeBody}
                  placeholder={t('persistant.knowledgeBody', 'What should the team remember?')}
                  placeholderTextColor={colors.textMuted}
                  multiline
                />
                <Pressable style={styles.secondaryButton} onPress={() => void createKnowledge()}>
                  <Text style={styles.secondaryButtonText}>{t('persistant.create', 'Create')}</Text>
                </Pressable>
              </View>
            ) : null}
            {knowledge.map((entry) => (
              <View key={entry.id} style={styles.card}>
                <View style={styles.cardHeader}>
                  <Text style={styles.cardTitle}>{entry.title}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('persistant.archiveKnowledge', 'Archive knowledge')}
                    onPress={() => void archiveKnowledge(entry)}
                  >
                    <Archive size={17} color={colors.textSecondary} />
                  </Pressable>
                </View>
                <Text style={styles.meta}>
                  {entry.kind} · {entry.scope}
                </Text>
                <Text style={styles.body}>{entry.body}</Text>
              </View>
            ))}
            {!loading && knowledge.length === 0 ? (
              <Text style={styles.empty}>{t('persistant.noKnowledge', 'No knowledge yet.')}</Text>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  )
}
