import { spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet } from '../theme/themed-styles'

export const persistantWorkStylesSheet = themedStyleSheet((colors) => ({
  screen: { flex: 1, backgroundColor: colors.bgBase },
  content: { padding: spacing.md, paddingBottom: spacing.xxl, gap: spacing.md },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.separator },
  tab: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm },
  tabSelected: { borderBottomWidth: 2, borderBottomColor: colors.accentBlue },
  tabText: { ...type.body, color: colors.textSecondary },
  tabTextSelected: { color: colors.textPrimary },
  loading: { marginTop: spacing.xl },
  error: { color: colors.statusRed, ...type.body },
  summary: { backgroundColor: colors.bgPanel, borderRadius: 12, padding: spacing.md },
  summaryTitle: { ...type.sectionHeaderProminent, color: colors.textPrimary },
  summaryText: { ...type.body, color: colors.textSecondary, marginTop: spacing.xs },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: colors.createActionFill,
    borderRadius: 10,
    flexDirection: 'row',
    gap: spacing.xs,
    justifyContent: 'center',
    paddingVertical: spacing.sm
  },
  primaryButtonText: { ...type.body, color: colors.onCreateActionFill, fontWeight: '600' },
  form: { backgroundColor: colors.bgPanel, borderRadius: 12, gap: spacing.sm, padding: spacing.md },
  input: {
    borderColor: colors.inputBorder,
    borderRadius: 8,
    borderWidth: 1,
    color: colors.textPrimary,
    minHeight: 42,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs
  },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
  secondaryButton: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderColor: colors.inputBorder,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs
  },
  secondaryButtonText: { ...type.body, color: colors.accentBlue, fontWeight: '600' },
  group: { gap: spacing.sm },
  groupTitle: {
    ...type.sectionHeaderProminent,
    color: colors.textSecondary,
    marginTop: spacing.sm
  },
  card: {
    backgroundColor: colors.bgPanel,
    borderColor: colors.borderSubtle,
    borderRadius: 12,
    borderWidth: 1,
    gap: spacing.xs,
    padding: spacing.md
  },
  cardHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between'
  },
  cardTitle: { ...type.body, color: colors.textPrimary, flex: 1, fontWeight: '600' },
  state: { color: colors.textSecondary, fontSize: 12, textTransform: 'capitalize' },
  meta: { color: colors.textMuted, fontSize: 12 },
  body: { ...type.body, color: colors.textSecondary },
  progress: { color: colors.agentWorking, fontSize: 13 },
  attention: { color: colors.agentQuestionText, fontSize: 13 },
  decision: { gap: spacing.xs },
  decisionOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  decisionButton: {
    borderColor: colors.agentQuestionText,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs
  },
  empty: { ...type.body, color: colors.textMuted, paddingVertical: spacing.xl, textAlign: 'center' }
}))
