import { ProcessingStatus } from '@pleey/domain/processing';
import { usePresentationTranslation } from '../i18n/use-presentation-translation';
import { Button } from '../ui/actions/button';
import { StatusBanner } from '../ui/feedback/status-banner';
import { ActionRow, ContentStack } from '../ui/layout/containers';
import type { useMediaProcessing } from './use-media-processing';
export function MediaProcessingStatus({ processing }: { readonly processing: ReturnType<typeof useMediaProcessing> }) {
  const { t } = usePresentationTranslation();
  const { receipt, pending, sending, paused, error } = processing;
  return (
    <ContentStack gap="sm">
      {pending && (
        <div role="status" aria-live="polite">
          {t(`shared.processing.${sending ? 'sending' : (receipt?.status ?? 'unknown')}`, {
            fileName: pending.fileName,
          })}
        </div>
      )}
      {error && <StatusBanner tone="error">{t(error)}</StatusBanner>}
      <ActionRow>
        {paused && (
          <Button intent="secondary" onClick={processing.refresh}>
            {t('shared.processing.refresh')}
          </Button>
        )}
        {(receipt?.status === ProcessingStatus.SUCCEEDED || receipt?.status === ProcessingStatus.FAILED) && (
          <Button intent="ghost" onClick={processing.startNew}>
            {t('shared.processing.newUpload')}
          </Button>
        )}
      </ActionRow>
    </ContentStack>
  );
}
