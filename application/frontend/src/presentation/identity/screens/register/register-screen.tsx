import { FormSection } from '../../../shared/forms/form-section';
import { PresentationForm } from '../../../shared/forms/presentation-form';
import { SubmitButton } from '../../../shared/forms/submit-button';
import { TextFormField } from '../../../shared/forms/text-form-field';
import { usePresentationTranslation } from '../../../shared/i18n/use-presentation-translation';
import { StatusBanner } from '../../../shared/ui/feedback/status-banner';
import { ContentStack } from '../../../shared/ui/layout/containers';
import { SupportingText } from '../../../shared/ui/layout/typography';
import { InlineTextLink } from '../../../shared/ui/navigation/links';
import { AuthFormCard } from '../shared/components/auth-form-card';
import { AuthLayout } from '../shared/components/auth-layout';
import { GuestLinkChoice } from '../shared/components/guest-link-choice';
import { IdentityLinkingStatus } from '../shared/components/identity-linking-status';
import { SecurityCheck } from '../shared/components/security-check';
import { useRegisterScreenState } from './use-register-screen-state';

export function RegisterScreen() {
  const { t } = usePresentationTranslation();
  const { captcha, errorMessage, linkGuest, setLinkGuest, form, canSubmit } = useRegisterScreenState();

  return (
    <AuthLayout>
      <AuthFormCard
        eyebrow={t('auth.register.eyebrow')}
        title={t('auth.register.title')}
        subtitle={t('auth.register.subtitle')}
      >
        <form.AppForm>
          <PresentationForm form={form}>
            <FormSection description={t('auth.register.formDescription')} legend={t('auth.register.formLegend')}>
              <ContentStack gap="sm">
                <form.AppField
                  name="username"
                  validators={{
                    onBlur: ({ value }) =>
                      value.trim().length === 0 ? t('auth.form.validation.usernameRequired') : undefined,
                  }}
                >
                  {() => (
                    <TextFormField
                      autoComplete="username"
                      label={t('auth.form.usernameLabel')}
                      placeholder={t('auth.form.usernamePlaceholder')}
                    />
                  )}
                </form.AppField>
                <form.AppField
                  name="email"
                  validators={{
                    onBlur: ({ value }) =>
                      value.trim().length === 0 ? t('auth.form.validation.emailRequired') : undefined,
                  }}
                >
                  {() => (
                    <TextFormField
                      autoComplete="email"
                      label={t('auth.form.emailLabel')}
                      placeholder={t('auth.form.emailPlaceholder')}
                      type="email"
                    />
                  )}
                </form.AppField>
                <form.AppField
                  name="password"
                  validators={{
                    onBlur: ({ value }) =>
                      value.trim().length === 0 ? t('auth.form.validation.passwordRequired') : undefined,
                  }}
                >
                  {() => (
                    <TextFormField
                      autoComplete="new-password"
                      label={t('auth.form.passwordLabel')}
                      placeholder={t('auth.form.passwordPlaceholder')}
                      type="password"
                    />
                  )}
                </form.AppField>
              </ContentStack>
            </FormSection>

            <GuestLinkChoice value={linkGuest} onChange={setLinkGuest} />
            <IdentityLinkingStatus />
            <StatusBanner tone="error">{errorMessage}</StatusBanner>

            <SecurityCheck action="signup" captcha={captcha} />

            <SubmitButton
              disabled={!canSubmit || !captcha.isVerified}
              label={t('auth.register.submitCta')}
              submittingLabel={t('auth.register.submittingCta')}
            />

            <SupportingText>
              {t('auth.register.signInPrompt')}{' '}
              <InlineTextLink to="/identity/sign-in">{t('auth.register.signInLink')}</InlineTextLink>
            </SupportingText>
          </PresentationForm>
        </form.AppForm>
      </AuthFormCard>
    </AuthLayout>
  );
}
