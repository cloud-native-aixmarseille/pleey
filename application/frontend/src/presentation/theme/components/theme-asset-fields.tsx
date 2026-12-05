import { MediaDeliveryUrls } from '@pleey/domain/media';
import { ProcessingStatus } from '@pleey/domain/processing';
import { THEME_ASSET_POLICY, ThemeMediaTarget, type ThemeOverrides } from '@pleey/domain/theme';
import type { OrganizationId } from '../../../domains/organization/entities/organization';
import { usePresentationTranslation } from '../../shared/i18n/use-presentation-translation';
import { MediaProcessingStatus } from '../../shared/media/media-processing-status';
import { useMediaProcessing } from '../../shared/media/use-media-processing';
import { Button } from '../../shared/ui/actions/button';
import { StatusBanner } from '../../shared/ui/feedback/status-banner';
import { FilePickerButton } from '../../shared/ui/forms/file-picker-button';
import { FormSectionFrame } from '../../shared/ui/forms/frames';
import { ContentStack } from '../../shared/ui/layout/containers';
import { InsetPanel } from '../../shared/ui/layout/panels';
import { SupportingText } from '../../shared/ui/layout/typography';
import { useWorkspaceDependencies } from '../../workspace/shared/contexts/workspace-dependencies-context';
import { themeBrandLogoStyle } from './theme-brand-surface.styles';
import { useThemeActionPermission } from './theme-permissions-context';

const urls = new MediaDeliveryUrls();
function ThemeAssetField({
  organizationId,
  themeId,
  kind,
  assetId,
  disabled,
  onChange,
}: {
  readonly organizationId: OrganizationId;
  readonly themeId: string;
  readonly kind: 'logoAssetId' | 'backgroundAssetId';
  readonly assetId: string | null | undefined;
  readonly disabled: boolean;
  readonly onChange: (id: string | null) => void;
}) {
  const { t } = usePresentationTranslation();
  const permission = useThemeActionPermission('uploadAsset');
  const { mediaRecovery } = useWorkspaceDependencies();
  const processing = useMediaProcessing(
    `theme:${organizationId}:${themeId}:${kind}`,
    {
      kind: ThemeMediaTarget.ASSET,
      resourceId: organizationId,
    },
    THEME_ASSET_POLICY,
    mediaRecovery,
  );
  const file = processing.file;
  const invalid = processing.invalid;
  const blocked = disabled || !permission.allowed || processing.sending;
  return (
    <FormSectionFrame legend={t(`theme.builder.${kind}`)}>
      <InsetPanel>
        <ContentStack>
          {assetId && (
            <img
              src={urls.theme(assetId)}
              style={themeBrandLogoStyle}
              alt={t('theme.studio.assetPreview', { asset: t(`theme.builder.${kind}`) })}
            />
          )}
          {!processing.receipt && (
            <FilePickerButton
              accept={THEME_ASSET_POLICY.acceptedMimeTypes.join(',')}
              disabled={blocked}
              inputProps={{ 'aria-label': t(`theme.builder.${kind}`) }}
              onSelect={processing.select}
            >
              {(props) => (
                <Button
                  {...props}
                  disabled={blocked}
                  permission={permission.permission}
                  permissionReason={permission.reason}
                  size="sm"
                  intent="secondary"
                >
                  {t(`theme.builder.${kind}`)}
                </Button>
              )}
            </FilePickerButton>
          )}
          {file && !processing.receipt && (
            <>
              <SupportingText>{file.name}</SupportingText>
              <Button disabled={blocked || Boolean(invalid)} onClick={() => void processing.submit()}>
                {t('shared.processing.submit')}
              </Button>
            </>
          )}
          {invalid && <StatusBanner tone="error">{t('shared.processing.invalid')}</StatusBanner>}
          <MediaProcessingStatus processing={processing} />
          {processing.receipt?.status === ProcessingStatus.SUCCEEDED && processing.receipt.resultAssetId && (
            <Button
              disabled={disabled}
              onClick={() => {
                onChange(processing.receipt?.resultAssetId ?? null);
                processing.startNew();
              }}
            >
              {t('shared.processing.applyAsset')}
            </Button>
          )}
          {assetId && (
            <Button intent="ghost" disabled={disabled} onClick={() => onChange(null)}>
              {t('theme.builder.removeAsset', { asset: t(`theme.builder.${kind}`) })}
            </Button>
          )}
        </ContentStack>
      </InsetPanel>
    </FormSectionFrame>
  );
}
export function ThemeAssetFields({
  organizationId,
  themeId,
  assets,
  disabled,
  onChange,
}: {
  readonly organizationId: OrganizationId;
  readonly themeId: string;
  readonly assets: NonNullable<ThemeOverrides['assets']>;
  readonly disabled: boolean;
  readonly onChange: (assets: ThemeOverrides['assets']) => void;
}) {
  const { t } = usePresentationTranslation();
  return (
    <section aria-label={t('theme.builder.groups.assets')}>
      <ContentStack>
        <SupportingText>{t('shared.processing.mediaHelp')}</SupportingText>
        {(['logoAssetId', 'backgroundAssetId'] as const).map((kind) => (
          <ThemeAssetField
            key={`${themeId}:${kind}`}
            organizationId={organizationId}
            themeId={themeId}
            kind={kind}
            assetId={assets[kind]}
            disabled={disabled}
            onChange={(id) => onChange({ ...assets, [kind]: id })}
          />
        ))}
      </ContentStack>
    </section>
  );
}
