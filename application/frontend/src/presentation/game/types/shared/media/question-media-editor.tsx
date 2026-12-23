import { QuestionMediaTarget, SHARED_QUESTION_MEDIA_POLICY } from '@pleey/domain/game';
import { ProcessingStatus } from '@pleey/domain/processing';
import { useEffect, useRef, useState } from 'react';
import type { PlayableMedia } from '../../../../../domains/game/types/shared/management/playable-management';
import { useAuth } from '../../../../identity/contexts/auth-context';
import { usePresentationTranslation } from '../../../../shared/i18n/use-presentation-translation';
import { useMediaAccess } from '../../../../shared/media/media-access-context';
import { MediaProcessingStatus } from '../../../../shared/media/media-processing-status';
import { useMediaProcessing } from '../../../../shared/media/use-media-processing';
import { Button } from '../../../../shared/ui/actions/button';
import { StatusBanner } from '../../../../shared/ui/feedback/status-banner';
import { ContentStack } from '../../../../shared/ui/layout/containers';
import { useWorkspaceDependencies } from '../../../../workspace/shared/contexts/workspace-dependencies-context';
import { PlayableMediaField } from './playable-media-field';

export function QuestionMediaEditor({
  questionId,
  media,
  questionText,
  disabled,
  translationRoot,
  onApplied,
  onRemove,
}: {
  readonly questionId: string;
  readonly media: PlayableMedia | null;
  readonly questionText: string;
  readonly disabled: boolean;
  readonly translationRoot: string;
  readonly onApplied: (media: PlayableMedia) => void;
  readonly onRemove: () => void;
}) {
  const { t } = usePresentationTranslation();
  const access = useMediaAccess();
  const { mediaRecovery } = useWorkspaceDependencies();
  const { identity } = useAuth();
  const scope = `${identity?.sessionId ?? ''}:${identity?.userId ?? ''}:${questionId}`;
  const current = useRef<string | null>(scope);
  current.current = scope;
  useEffect(
    () => () => {
      current.current = null;
    },
    [],
  );
  const processing = useMediaProcessing(
    `question:${questionId}`,
    {
      kind: QuestionMediaTarget.QUESTION,
      resourceId: questionId,
    },
    SHARED_QUESTION_MEDIA_POLICY,
    mediaRecovery,
  );
  const [previewError, setPreviewError] = useState(false);
  const file = processing.file;
  const invalid = processing.invalid;
  const apply = async () => {
    const id = processing.receipt?.resultAssetId;
    if (!id) return;
    setPreviewError(false);
    try {
      const result = await access.renew({ id });
      if (current.current === scope) onApplied(result);
    } catch {
      if (current.current === scope) setPreviewError(true);
    }
  };
  return (
    <ContentStack gap="sm">
      <fieldset disabled={disabled || processing.sending || Boolean(processing.receipt)}>
        <PlayableMediaField
          acceptedMimeTypes={SHARED_QUESTION_MEDIA_POLICY.acceptedMimeTypes.join(',')}
          activePrompt={t(`${translationRoot}.mediaActivePrompt`)}
          discardLabel={t(`${translationRoot}.clearMediaSelection`)}
          error={invalid ? t('shared.processing.invalid') : undefined}
          helpText={t('shared.processing.mediaHelp')}
          media={media}
          mediaFile={file}
          onFileSelect={processing.select}
          onRemovePersisted={onRemove}
          pickerLabel={t(`${translationRoot}.mediaPickerLabel`)}
          previewLabel={t(`${translationRoot}.mediaLabel`)}
          prompt={t(`${translationRoot}.mediaPrompt`)}
          questionText={questionText}
          removeLabel={t(`${translationRoot}.removeMedia`)}
          replaceLabel={t(`${translationRoot}.replaceMedia`)}
          savedLabel={t(`${translationRoot}.mediaSavedBadge`)}
          unsavedLabel={t(`${translationRoot}.mediaUnsavedBadge`)}
        />
      </fieldset>
      {file && !processing.receipt && (
        <Button disabled={disabled || processing.sending || Boolean(invalid)} onClick={() => void processing.submit()}>
          {t('shared.processing.submit')}
        </Button>
      )}
      <MediaProcessingStatus processing={processing} />
      {processing.receipt?.status === ProcessingStatus.SUCCEEDED && (
        <Button intent="secondary" disabled={disabled} onClick={() => void apply()}>
          {t('shared.processing.refreshPreview')}
        </Button>
      )}
      {previewError && <StatusBanner tone="error">{t('shared.processing.connectionInterrupted')}</StatusBanner>}
    </ContentStack>
  );
}
