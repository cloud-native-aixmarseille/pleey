import { PLAYABLE_CONTENT_DEFAULTS, PLAYABLE_CONTENT_LIMITS } from '@pleey/domain/game';
import { useEffect, useMemo, useState } from 'react';
import type { PlayableMedia } from '../../../../../domains/game/types/shared/management/playable-management';
import { useCapabilities } from '../../../../shared/contexts/capabilities-context';
import { usePresentationTranslation } from '../../../../shared/i18n/use-presentation-translation';
import { Button } from '../../../../shared/ui/actions/button';
import { Badge } from '../../../../shared/ui/feedback/badge';
import { Checkbox } from '../../../../shared/ui/forms/checkbox';
import { FieldShell } from '../../../../shared/ui/forms/field-shell';
import { Input } from '../../../../shared/ui/forms/input';
import { Select } from '../../../../shared/ui/forms/select';
import { Textarea } from '../../../../shared/ui/forms/textarea';
import { AppIcon } from '../../../../shared/ui/icons/app-icon';
import { ActionRow, ContentStack, ResponsiveGrid, SplitWrapRow } from '../../../../shared/ui/layout/containers';
import { ElevatedPanel, InsetPanel } from '../../../../shared/ui/layout/panels';
import { Heading, SupportingText } from '../../../../shared/ui/layout/typography';
import { useWorkspaceDependencies } from '../../../../workspace/shared/contexts/workspace-dependencies-context';
import { QuestionMediaEditor } from '../media/question-media-editor';
import { type PlayableItemEditorState, type PlayableItemKindConfig } from './playable-content-management-types.js';
import {
  type PlayableManagementValidationIssue,
  type PlayableManagementValidationIssueCode,
} from './playable-item-editor-validator';
import { resolvePlayableItemKindOption } from './playable-item-kind-option.js';
import { type PlayableManagementDropPreview } from './playable-management-drag-placement';
import { PlayableManagementOutcomesEditor } from './playable-management-outcomes-editor';
import { MAX_PLAYABLE_OUTCOME_COUNT, playableOutcomeEditorPolicy } from './playable-outcome-editor-policy';

interface PlayableManagementPromptEditorProps {
  readonly allowMedia?: boolean;
  readonly editorState: PlayableItemEditorState;
  readonly isSaving: boolean;
  readonly itemKindConfig?: PlayableItemKindConfig;
  readonly itemNumber: number | null;
  readonly translationRoot: string;
  readonly onSave: () => void;
  readonly onMediaApplied: (questionId: string, media: PlayableMedia) => void;
  readonly setEditorState: (editorState: PlayableItemEditorState) => void;
}

function resolveValidationTranslationKey(
  code: PlayableManagementValidationIssueCode,
): `validation.${PlayableManagementValidationIssueCode}` {
  return `validation.${code}`;
}

export function PlayableManagementPromptEditor({
  allowMedia = false,
  editorState,
  isSaving,
  itemKindConfig,
  itemNumber,
  onSave,
  onMediaApplied,
  setEditorState,
  translationRoot,
}: PlayableManagementPromptEditorProps) {
  const { media } = useCapabilities();
  const { t } = usePresentationTranslation();
  const { playableItemEditorValidator } = useWorkspaceDependencies();
  const [visibleOutcomeCount, setVisibleOutcomeCount] = useState(() =>
    playableOutcomeEditorPolicy.resolveInitialOutcomeCount(editorState, itemKindConfig),
  );
  const [draggedOutcomeIndex, setDraggedOutcomeIndex] = useState<number | null>(null);
  const [dropPreview, setDropPreview] = useState<PlayableManagementDropPreview | null>(null);
  const selectedKindOption = resolvePlayableItemKindOption(itemKindConfig, editorState.kind);
  const fixedOptions = selectedKindOption?.fixedOptions;
  const validationIssues: readonly PlayableManagementValidationIssue[] = useMemo(
    () => playableItemEditorValidator.validate(editorState, itemKindConfig),
    [editorState, itemKindConfig, playableItemEditorValidator],
  );
  const isReadyToSave = validationIssues.length === 0;
  const canReorderOutcomes = fixedOptions === undefined && visibleOutcomeCount > 2;

  useEffect(() => {
    setVisibleOutcomeCount(playableOutcomeEditorPolicy.resolveInitialOutcomeCount(editorState, itemKindConfig));
  }, [editorState.id, editorState.kind, itemKindConfig, editorState]);

  const visibleOutcomeIndexes = Array.from(
    { length: fixedOptions?.length ?? visibleOutcomeCount },
    (_, index) => index,
  );

  return (
    <ElevatedPanel padding="lg">
      <ContentStack gap="lg">
        <SplitWrapRow>
          <ContentStack gap="xs">
            <Heading level={2}>
              {itemNumber === null
                ? t(`${translationRoot}.createItemTitle`)
                : t(`${translationRoot}.editItemTitle`, { position: itemNumber })}
            </Heading>
            <SupportingText>{t(`${translationRoot}.editorSubtitle`)}</SupportingText>
          </ContentStack>
          <ActionRow justify="end">
            <Badge tone={isReadyToSave ? 'success' : 'warning'}>
              {isReadyToSave ? t(`${translationRoot}.ready`) : t(`${translationRoot}.incomplete`)}
            </Badge>
            <Button
              disabled={!isReadyToSave || isSaving}
              leftSection={<AppIcon name="save" size={14} />}
              onClick={onSave}
            >
              {editorState.id ? t(`${translationRoot}.saveItem`) : t(`${translationRoot}.createItem`)}
            </Button>
          </ActionRow>
        </SplitWrapRow>

        <FieldShell id="playable-item-text" label={t(`${translationRoot}.itemTextLabel`)} required>
          <Textarea
            id="playable-item-text"
            onChange={(event) => setEditorState({ ...editorState, text: event.target.value })}
            rows={4}
            value={editorState.text}
          />
        </FieldShell>

        {itemKindConfig ? (
          <FieldShell id="playable-item-kind" label={t(`${translationRoot}.kindLabel`)}>
            <Select
              id="playable-item-kind"
              onChange={(event) => {
                const nextKindOption = itemKindConfig.options.find((option) => option.value === event.target.value);

                if (!nextKindOption) {
                  return;
                }

                setEditorState({
                  ...editorState,
                  correctPositions:
                    nextKindOption.correctSelectionMode === 'single'
                      ? ['0']
                      : editorState.correctPositions.length > 0
                        ? playableOutcomeEditorPolicy.normalizeCorrectPositions(editorState.correctPositions)
                        : ['0'],
                  kind: nextKindOption.value,
                });
              }}
              value={editorState.kind ?? itemKindConfig.defaultKind}
            >
              {itemKindConfig.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {t(option.labelKey)}
                </option>
              ))}
            </Select>
          </FieldShell>
        ) : null}

        {allowMedia && media ? (
          <ContentStack gap="sm">
            <Heading level={3}>{t(`${translationRoot}.mediaLabel`)}</Heading>
            {editorState.id ? (
              <QuestionMediaEditor
                key={editorState.id}
                questionId={editorState.id}
                media={editorState.media}
                questionText={editorState.text}
                disabled={isSaving}
                translationRoot={translationRoot}
                onApplied={(media) => {
                  if (editorState.id) onMediaApplied(editorState.id, media);
                }}
                onRemove={() => setEditorState({ ...editorState, media: null, clearMedia: true })}
              />
            ) : (
              <SupportingText>{t('shared.processing.saveQuestionFirst')}</SupportingText>
            )}
          </ContentStack>
        ) : null}

        <ContentStack gap="sm">
          <Heading level={3}>{t(`${translationRoot}.outcomesTitle`)}</Heading>

          <ContentStack gap="sm">
            <PlayableManagementOutcomesEditor
              canReorderOutcomes={canReorderOutcomes}
              draggedOutcomeIndex={draggedOutcomeIndex}
              dropPreview={dropPreview}
              editorState={editorState}
              fixedOptions={fixedOptions}
              itemKindConfig={itemKindConfig}
              setDraggedOutcomeIndex={setDraggedOutcomeIndex}
              setDropPreview={setDropPreview}
              setEditorState={setEditorState}
              setVisibleOutcomeCount={setVisibleOutcomeCount}
              translationRoot={translationRoot}
              visibleOutcomeCount={visibleOutcomeCount}
              visibleOutcomeIndexes={visibleOutcomeIndexes}
            />
          </ContentStack>
          {fixedOptions === undefined && visibleOutcomeCount < MAX_PLAYABLE_OUTCOME_COUNT ? (
            <ActionRow justify="end">
              <Button
                intent="ghost"
                leftSection={<AppIcon name="plus" size={14} />}
                onClick={() => setVisibleOutcomeCount((count) => Math.min(MAX_PLAYABLE_OUTCOME_COUNT, count + 1))}
                size="sm"
              >
                {t(`${translationRoot}.addOutcome`)}
              </Button>
            </ActionRow>
          ) : null}
        </ContentStack>

        <details>
          <summary>{t(`${translationRoot}.advancedSettings`)}</summary>
          <ContentStack gap="sm" marginTop="sm">
            <Checkbox
              checked={editorState.timeLimit === null}
              label={t(`${translationRoot}.untimedLabel`)}
              onChange={(event) =>
                setEditorState({
                  ...editorState,
                  timeLimit: event.currentTarget.checked ? null : String(PLAYABLE_CONTENT_DEFAULTS.timeLimit),
                })
              }
            />
            <ResponsiveGrid columns={{ base: 1, sm: 2 }} gap="md">
              <FieldShell
                id="playable-item-time-limit"
                label={t(`${translationRoot}.timeLimitLabel`)}
                required={editorState.timeLimit !== null}
              >
                <Input
                  id="playable-item-time-limit"
                  min={PLAYABLE_CONTENT_LIMITS.minTimeLimitSeconds}
                  max={PLAYABLE_CONTENT_LIMITS.maxInteger}
                  step={1}
                  disabled={editorState.timeLimit === null}
                  onChange={(event) => setEditorState({ ...editorState, timeLimit: event.target.value })}
                  type="number"
                  value={editorState.timeLimit ?? ''}
                />
              </FieldShell>
              <FieldShell id="playable-item-points" label={t(`${translationRoot}.pointsLabel`)} required>
                <Input
                  id="playable-item-points"
                  min={PLAYABLE_CONTENT_LIMITS.minPoints}
                  max={PLAYABLE_CONTENT_LIMITS.maxInteger}
                  step={1}
                  onChange={(event) => setEditorState({ ...editorState, points: event.target.value })}
                  type="number"
                  value={editorState.points}
                />
              </FieldShell>
            </ResponsiveGrid>
          </ContentStack>
        </details>

        {validationIssues.length > 0 ? (
          <InsetPanel tone="accent">
            <SupportingText>
              {t(`${translationRoot}.validationSummary`, {
                count: String(validationIssues.length),
              })}{' '}
              {validationIssues
                .map((issue) => t(`${translationRoot}.${resolveValidationTranslationKey(issue.code)}`))
                .join(' ')}
            </SupportingText>
          </InsetPanel>
        ) : null}
      </ContentStack>
    </ElevatedPanel>
  );
}
