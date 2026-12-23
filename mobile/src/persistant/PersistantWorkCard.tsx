import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { Check } from 'lucide-react-native'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useThemedStyles } from '../theme/themed-styles'
import type { PersistantWork, PersistantWorkBoardItem } from './persistant-work-operations'
import { persistantWorkStylesSheet } from './persistant-work-styles'

function stateLabel(state: PersistantWork['state']): string {
  return state.replaceAll('_', ' ')
}

export function PersistantWorkCard({
  item,
  busy,
  onUpdate,
  onResolveDecision
}: {
  item: PersistantWorkBoardItem
  busy: boolean
  onUpdate: (work: PersistantWork, state: PersistantWork['state']) => void
  onResolveDecision: (
    decision: PersistantWorkBoardItem['decisions'][number],
    resolution: string
  ) => void
}) {
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const styles = useThemedStyles(persistantWorkStylesSheet)
  const next =
    item.work.state === 'completed'
      ? 'active'
      : item.work.state === 'active'
        ? 'completed'
        : 'active'
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={styles.cardTitle}>{item.work.title}</Text>
        <Text style={styles.state}>{stateLabel(item.work.state)}</Text>
      </View>
      {item.work.objective ? <Text style={styles.body}>{item.work.objective}</Text> : null}
      <Text style={styles.meta}>
        {item.work.project ?? t('persistant.sharedProject', 'shared')} · {item.workers.running}/
        {item.workers.total} {t('persistant.workers', 'workers')}
        {item.workers.failed > 0
          ? ` · ${item.workers.failed} ${t('persistant.failedWorkers', 'failed')}`
          : ''}
      </Text>
      {item.progress ? <Text style={styles.progress}>{item.progress.text}</Text> : null}
      {item.decisions.map((decision) => (
        <View key={decision.id} style={styles.decision}>
          <Text style={styles.attention}>{decision.question}</Text>
          <View style={styles.decisionOptions}>
            {decision.options.map((option) => (
              <Pressable
                key={option}
                style={styles.decisionButton}
                disabled={busy}
                onPress={() => onResolveDecision(decision, option)}
              >
                <Text style={styles.secondaryButtonText}>{option}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
      <Pressable
        style={styles.secondaryButton}
        disabled={busy}
        onPress={() => onUpdate(item.work, next)}
      >
        {busy ? (
          <ActivityIndicator size="small" color={colors.accentBlue} />
        ) : (
          <Check size={16} color={colors.accentBlue} />
        )}
        <Text style={styles.secondaryButtonText}>
          {next === 'completed'
            ? t('persistant.complete', 'Complete')
            : t('persistant.start', 'Start')}
        </Text>
      </Pressable>
    </View>
  )
}
