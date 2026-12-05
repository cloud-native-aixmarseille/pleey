import { IdentityTransferState } from '@pleey/domain/identity';
import { useActorRef, useSelector } from '@xstate/react';
import { inject, injectable } from 'inversify';
import { createElement, type PropsWithChildren, type ReactNode, useEffect, useMemo, useRef } from 'react';
import { waitFor } from 'xstate';
import {
  WORKSPACE_SELECTION_PORT,
  type WorkspaceSelectionPort,
} from '../../../../application/workspace/ports/workspace-selection.port';
import { IdentitySessionStatus } from '../../../../domains/identity/entities/identity-session-status';
import { AuthError } from '../../../../domains/identity/errors/auth-error';
import { AuthErrorCode } from '../../../../domains/identity/errors/auth-error-code';
import {
  IdentityLinkingPolicy,
  IdentityOperationResultKind,
  type IdentityWorkflowResult,
} from '../../../../domains/identity/services/identity-linking-policy';
import { type StoragePort, StoragePortToken } from '../../../../domains/shared/ports/storage.port';
import { StorageKey } from '../../../../domains/shared/value-objects/storage-key';
import { IdentityLinkingHint } from '../../../../infrastructure/identity/identity-linking-hint';
import { createIdentityWorkflow } from '../../../../infrastructure/identity/identity-workflow';
import { NativeAuthRepository } from '../../../../infrastructure/identity/native-auth.repository';
import { NativeAuthenticationClient } from '../../../../infrastructure/identity/native-authentication-client';
import { type AuthContextValue, AuthProvider } from '../../../../presentation/identity/contexts/auth-context';
import { AppProviderOrder, BaseAppProviderFactory } from '../../app-provider-factory';

interface AppAuthProviderDependencies {
  readonly authentication: NativeAuthenticationClient;
  readonly repository: NativeAuthRepository;
  readonly linkingHint: IdentityLinkingHint;
  readonly workspaceSelection: WorkspaceSelectionPort;
  readonly storage: StoragePort;
  readonly linkingPolicy: IdentityLinkingPolicy;
}

function AppAuthProvider({
  children,
  dependencies,
}: PropsWithChildren<{ readonly dependencies: AppAuthProviderDependencies }>) {
  const { authentication, repository } = dependencies;
  const native = authentication.client.useSession();
  const restoredSession = useRef(false);
  if (!native.isPending && !native.error) restoredSession.current = true;
  const workflowLogic = useMemo(() => createIdentityWorkflow(dependencies.linkingPolicy), [dependencies.linkingPolicy]);
  const actor = useActorRef(workflowLogic);
  const workflow = useSelector(actor, (snapshot) => snapshot);
  const previousSession = useRef<string | null>(null);
  const previousIdentity = useRef<string | null | undefined>(undefined);
  const sessionId = native.data?.session.id ?? null;
  useEffect(() => {
    if (native.isPending || native.error) return;
    const userId = native.data?.user.id ?? null;
    if (userId === null || (previousIdentity.current !== undefined && previousIdentity.current !== userId)) {
      try {
        dependencies.storage.removeItem(StorageKey.THEME_DRAFTS);
      } catch {
        /* Optional local drafts cannot block identity recovery. */
      }
    }
    previousIdentity.current = userId;
    if (previousSession.current !== sessionId) dependencies.workspaceSelection.clear();
    previousSession.current = sessionId;
  }, [
    sessionId,
    native.data?.user.id,
    native.isPending,
    native.error,
    dependencies.workspaceSelection,
    dependencies.storage,
  ]);

  async function run(execute: () => Promise<IdentityWorkflowResult>): Promise<void> {
    const operation = { id: crypto.randomUUID(), execute };
    if (!actor.getSnapshot().can({ type: 'RUN', operation }))
      throw new AuthError(AuthErrorCode.SESSION_UNAVAILABLE, { operation: 'identityBusy' });
    actor.send({ type: 'RUN', operation });
    const completed = await waitFor(actor, (snapshot) => snapshot.context.completed?.id === operation.id);
    if (completed.context.completed?.error) {
      throw completed.context.completed.error;
    }
  }

  async function linkIntent(linkGuest: boolean | undefined): Promise<string | undefined> {
    const current = await authentication.check();
    if (!current?.user.isAnonymous) return undefined;
    const context = actor.getSnapshot().context;
    const sameSession = context.linkSessionId === current.session.id;
    const existing = sameSession ? context.linking : null;
    const terminal =
      existing &&
      [
        IdentityTransferState.CANCELLED,
        IdentityTransferState.CANCELLED_PARTIAL,
        IdentityTransferState.EXPIRED,
        IdentityTransferState.EXPIRED_PARTIAL,
        IdentityTransferState.RESTORE_INVALIDATED,
        IdentityTransferState.RESTORE_INVALIDATED_PARTIAL,
      ].includes(existing.state);
    const recoveryId = !terminal
      ? ((sameSession ? context.intentId : null) ?? dependencies.linkingHint.read(current.session.id))
      : null;
    if (recoveryId) {
      actor.send({ type: 'PREPARE_LINK', id: recoveryId, sessionId: current.session.id });
      return recoveryId;
    }
    if (linkGuest === undefined) throw new AuthError(AuthErrorCode.LINK_CHOICE_REQUIRED, { operation: 'signIn' });
    if (!linkGuest) {
      await repository.logout();
      dependencies.linkingHint.clear();
      return undefined;
    }
    const id = terminal
      ? crypto.randomUUID()
      : ((sameSession ? context.intentId : null) ??
        dependencies.linkingHint.read(current.session.id) ??
        crypto.randomUUID());
    dependencies.linkingHint.write(current.session.id, id);
    actor.send({ type: 'PREPARE_LINK', id, sessionId: current.session.id });
    return id;
  }

  useEffect(() => {
    if (!native.data?.user.isAnonymous) return;
    const id = dependencies.linkingHint.read(native.data.session.id);
    if (id && actor.getSnapshot().context.linkSessionId !== native.data.session.id) {
      actor.send({ type: 'PREPARE_LINK', id, sessionId: native.data.session.id });
      void run(async () => ({
        kind: IdentityOperationResultKind.LINK_STATE,
        transfer: await repository.readLink(id),
      })).catch(() => {});
    }
  }, [native.data?.session.id, native.data?.user.isAnonymous, dependencies.linkingHint, actor, repository]);

  const available = !native.error && !native.isPending;
  const hasCurrentLinkIntent = Boolean(
    native.data?.user.isAnonymous && workflow.context.intentId && workflow.context.linkSessionId === sessionId,
  );
  const value: AuthContextValue = {
    user: native.data ? repository.user(native.data) : null,
    identity:
      available && native.data
        ? {
            userId: native.data.user.id,
            sessionId: native.data.session.id,
            anonymous: Boolean(native.data.user.isAnonymous),
          }
        : null,
    sessionStatus: native.error
      ? IdentitySessionStatus.UNAVAILABLE
      : native.isPending
        ? IdentitySessionStatus.CHECKING
        : native.data
          ? IdentitySessionStatus.AVAILABLE
          : IdentitySessionStatus.ABSENT,
    hasRestoredSession: restoredSession.current || Boolean(native.data),
    linking: hasCurrentLinkIntent ? workflow.context.linking : null,
    hasLinkIntent: hasCurrentLinkIntent,
    identityBusy: workflow.matches('executing'),
    checkSession: async () => {
      await authentication.check();
    },
    ensureGuest: async (signal) => {
      await authentication.ensureGuest(signal);
    },
    signIn: (input) =>
      run(async () => repository.login(input.email, input.password, await linkIntent(input.linkGuest))),
    register: (input) =>
      run(async () =>
        repository.register(
          input.username,
          input.email,
          input.password,
          input.captchaToken,
          await linkIntent(input.linkGuest),
        ),
      ),
    signOut: () =>
      run(async () => {
        const current = await authentication.check();
        const context = actor.getSnapshot().context;
        if (
          current?.user.isAnonymous &&
          context.linkSessionId === current.session.id &&
          context.intentId &&
          (!context.linking ||
            [
              IdentityTransferState.PREPARED,
              IdentityTransferState.VERIFIED,
              IdentityTransferState.APPLYING,
              IdentityTransferState.NEEDS_DECISION,
            ].includes(context.linking.state))
        ) {
          throw new AuthError(AuthErrorCode.LINK_PENDING, { operation: 'cancelLinkBeforeSignOut' });
        }
        await repository.logout();
        dependencies.linkingHint.clear();
        return { kind: IdentityOperationResultKind.SIGNED_OUT };
      }),
    refreshLink: () =>
      run(async () => {
        const intentId = actor.getSnapshot().context.intentId;
        if (actor.getSnapshot().context.linkSessionId !== authentication.sessionKey)
          throw new AuthError(AuthErrorCode.SESSION_CHANGED, { operation: 'refreshLink' });
        if (!intentId) throw new AuthError(AuthErrorCode.LINK_PENDING, { operation: 'missingLink' });
        return { kind: IdentityOperationResultKind.LINK_STATE, transfer: await repository.readLink(intentId) };
      }),
    decideLink: (choice) =>
      run(async () => {
        const transfer = actor.getSnapshot().context.linking;
        if (actor.getSnapshot().context.linkSessionId !== authentication.sessionKey)
          throw new AuthError(AuthErrorCode.SESSION_CHANGED, { operation: 'decideLink' });
        if (!transfer) throw new AuthError(AuthErrorCode.LINK_PENDING, { operation: 'missingLink' });
        return {
          kind: IdentityOperationResultKind.LINK_STATE,
          transfer: await repository.decideLink(transfer.id, transfer.generation, choice),
        };
      }),
    requestPasswordReset: (email, locale, captchaToken) => repository.requestPasswordReset(email, locale, captchaToken),
    resetPassword: (token, password) => repository.resetPassword(token, password),
    updateProfile: async (input) => {
      await repository.updateProfile(input);
    },
    regenerateAvatar: async () => {
      await repository.regenerateAvatar();
    },
  };
  return createElement(AuthProvider, { value }, children);
}

@injectable()
export class AppAuthProviderFactory extends BaseAppProviderFactory {
  readonly order = AppProviderOrder.AUTH;
  constructor(
    @inject(NativeAuthenticationClient) private readonly authentication: NativeAuthenticationClient,
    @inject(NativeAuthRepository) private readonly repository: NativeAuthRepository,
    @inject(IdentityLinkingHint) private readonly linkingHint: IdentityLinkingHint,
    @inject(WORKSPACE_SELECTION_PORT) private readonly workspaceSelection: WorkspaceSelectionPort,
    @inject(StoragePortToken) private readonly storage: StoragePort,
    @inject(IdentityLinkingPolicy) private readonly linkingPolicy: IdentityLinkingPolicy,
  ) {
    super();
  }

  protected create(children: ReactNode): ReactNode {
    return createElement(
      AppAuthProvider,
      {
        dependencies: {
          authentication: this.authentication,
          repository: this.repository,
          linkingHint: this.linkingHint,
          workspaceSelection: this.workspaceSelection,
          storage: this.storage,
          linkingPolicy: this.linkingPolicy,
        },
      },
      children,
    );
  }
}
