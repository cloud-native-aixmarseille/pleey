import { IdentityTransferState } from '@pleey/domain/identity';
import { useState } from 'react';
import { usePresentationForm } from '../../../shared/forms/use-presentation-form';
import { useAuth } from '../../contexts/auth-context';
import { useAuthFormSubmit } from '../../hooks/use-auth-form-submit';
import { useCaptcha } from '../../hooks/use-captcha';

export function useRegisterScreenState() {
  const { register, identityBusy, hasRestoredSession, linking } = useAuth();
  const { errorMessage, clearError, handleError } = useAuthFormSubmit();

  const captcha = useCaptcha();
  const [linkGuest, setLinkGuest] = useState<boolean | undefined>(undefined);
  const form = usePresentationForm({
    defaultValues: {
      username: '',
      email: '',
      password: '',
    },
    onSubmit: async ({ value }) => {
      const captchaToken = captcha.consumeToken();
      if (!captchaToken) return;
      clearError();

      try {
        await register({ ...value, captchaToken, linkGuest });
        form.reset();
      } catch (error) {
        handleError(error);
      }
    },
  });

  return {
    captcha,
    errorMessage,
    linkGuest,
    setLinkGuest,
    form,
    canSubmit: hasRestoredSession && !identityBusy && linking?.state !== IdentityTransferState.COMPLETED,
  };
}
