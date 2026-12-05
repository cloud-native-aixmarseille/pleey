import { useState } from 'react';
import { usePresentationForm } from '../../../shared/forms/use-presentation-form';
import { usePresentationNavigate } from '../../../shared/routing/router';
import { useAuth } from '../../contexts/auth-context';
import { useAuthFormSubmit } from '../../hooks/use-auth-form-submit';

const DEFAULT_SIGN_IN_REDIRECT = '/workspace/dashboard';

function resolvePostSignInRoute(): string {
  const searchParams = new URLSearchParams(window.location.search);
  const redirectTo = searchParams.get('redirectTo');

  if (!redirectTo?.startsWith('/') || redirectTo.startsWith('//')) {
    return DEFAULT_SIGN_IN_REDIRECT;
  }

  const parsedRedirect = new URL(redirectTo, window.location.origin);

  if (parsedRedirect.pathname === '/identity/sign-in') {
    return DEFAULT_SIGN_IN_REDIRECT;
  }

  return `${parsedRedirect.pathname}${parsedRedirect.search}${parsedRedirect.hash}`;
}

export function useSignInScreenState() {
  const { hasRestoredSession, identityBusy, signIn, signOut, user } = useAuth();
  const navigate = usePresentationNavigate();
  const { errorMessage, clearError, handleError } = useAuthFormSubmit();

  const [linkGuest, setLinkGuest] = useState<boolean | undefined>(undefined);
  const form = usePresentationForm({
    defaultValues: {
      email: '',
      password: '',
    },
    onSubmit: async ({ value }) => {
      clearError();

      try {
        await signIn({ ...value, linkGuest });
        navigate(resolvePostSignInRoute());
      } catch (error) {
        handleError(error);
      }
    },
  });

  return {
    errorMessage,
    linkGuest,
    setLinkGuest,
    form,
    handleNavigateDashboard: () => navigate('/workspace/dashboard'),
    handleSignOut: async () => {
      try {
        await signOut();
      } catch (error) {
        handleError(error);
      }
    },
    hasRestoredSession,
    identityBusy,
    user,
  };
}
