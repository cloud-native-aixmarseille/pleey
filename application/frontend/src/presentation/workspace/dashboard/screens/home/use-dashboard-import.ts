import { PlayableContentImportErrorKind, resolvePlayableContentImportErrorKind } from '@pleey/domain/errors';
import { ImportSubmissionErrorCode, ProcessingStatus } from '@pleey/domain/processing';
import { useEffect, useRef, useState } from 'react';
import type { DashboardHomeActionsFacade } from '../../../../../application/workspace/dashboard/facades/dashboard-home-actions.facade';
import type { ImportSubmission, PendingImport } from '../../../../../domains/game/imports/import-submission';
import type { GameTypeDescriptor } from '../../../../../domains/game/types/shared/game-type-catalog';
import type { ProjectId } from '../../../../../domains/project/entities/project';
import { useAuth } from '../../../../identity/contexts/auth-context';
import { useCapabilities } from '../../../../shared/contexts/capabilities-context';
import { resolvePresentationErrorCode } from '../../../../shared/errors/resolve-presentation-error-message';
import { usePresentationNavigate } from '../../../../shared/routing/router';
import { createEmptyDashboardGameForm, type DashboardGameFormValues } from './components/dashboard-game-form-values';

export interface ImportProgress {
  readonly status: ProcessingStatus | null;
  readonly fileName: string;
  readonly failureItemIndex: number | null;
  readonly paused: boolean;
  readonly disabled: boolean;
  readonly refresh: () => void;
  readonly startNew: (() => void) | null;
  readonly openResult: (() => void) | null;
}
interface ImportViewState {
  readonly scope: string;
  readonly pending: PendingImport | null;
  readonly receipt: ImportSubmission | null;
  readonly error: string | null;
  readonly paused: boolean;
  readonly submitting: boolean;
  readonly open: boolean;
}
const terminal = (status: ProcessingStatus | undefined) =>
  status === ProcessingStatus.SUCCEEDED || status === ProcessingStatus.FAILED;
function failureKey(code: string | null): string {
  const kind = resolvePlayableContentImportErrorKind(code ?? '');
  if (kind === PlayableContentImportErrorKind.EmptyFile) return 'dashboard.games.import.emptyError';
  if (kind === PlayableContentImportErrorKind.UnsupportedFormat) return 'dashboard.games.import.unsupportedFormat';
  if (kind === PlayableContentImportErrorKind.InvalidFile || code === ImportSubmissionErrorCode.INVALID_INPUT)
    return 'dashboard.games.import.invalidFormat';
  if (code === ImportSubmissionErrorCode.CONFLICT) return 'dashboard.games.import.conflict';
  if (code === ImportSubmissionErrorCode.ACCESS_REVOKED) return 'dashboard.games.import.accessRevoked';
  return 'dashboard.games.import.failed';
}

export function useDashboardImport(
  actions: DashboardHomeActionsFacade,
  projectId: ProjectId | null,
  gameTypes: readonly GameTypeDescriptor[],
) {
  const { identity } = useAuth();
  const { imports: enabled } = useCapabilities();
  const navigate = usePresentationNavigate();
  const userId = identity?.userId ?? null;
  const scope = `${identity?.sessionId ?? ''}:${userId ?? ''}:${projectId ?? ''}`;
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const mounted = useRef(false);
  const [view, setView] = useState<ImportViewState>({
    scope,
    pending: null,
    receipt: null,
    error: null,
    paused: false,
    submitting: false,
    open: false,
  });
  const [form, setForm] = useState<DashboardGameFormValues>(() => createEmptyDashboardGameForm(gameTypes));
  const [file, setFile] = useState<File | null>(null);
  const [refresh, setRefresh] = useState(0);
  const visible = view.scope === scope;
  const pending = visible ? view.pending : null;
  const receipt = visible ? view.receipt : null;
  const busy = visible && view.submitting;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let restored: PendingImport | null = null;
    let error: string | null = null;
    try {
      if (userId && projectId) restored = actions.imports.pending(userId, projectId);
    } catch {
      error = 'dashboard.games.import.browserStorageUnavailable';
    }
    setView({
      scope,
      pending: restored,
      receipt: null,
      error,
      paused: false,
      submitting: false,
      open: Boolean(restored),
    });
    setFile(null);
    if (restored) setForm({ title: restored.title, description: restored.description ?? '', type: restored.gameType });
    else setForm(createEmptyDashboardGameForm(gameTypes));
  }, [scope, userId, projectId, actions.imports, gameTypes]);

  useEffect(() => {
    if (!pending || !visible || !view.open || busy || terminal(receipt?.status)) return;
    const stopped = new AbortController();
    const deadline = Date.now() + 5 * 60 * 1000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    const poll = async () => {
      try {
        const result = await actions.imports.inspect(
          pending.id,
          AbortSignal.any([stopped.signal, AbortSignal.timeout(15000)]),
        );
        if (stopped.signal.aborted || currentScope.current !== scope) return;
        if (!result) {
          setView((current) => ({ ...current, paused: true, error: 'dashboard.games.import.notAccepted' }));
          return;
        }
        if (result.projectId !== projectId) return;
        failures = 0;
        setView((current) => ({
          ...current,
          receipt: result,
          error: result.status === ProcessingStatus.FAILED ? failureKey(result.failureCode) : null,
          paused: false,
        }));
        if (terminal(result.status)) return;
        if (!enabled) {
          setView((current) => ({ ...current, paused: true, error: 'dashboard.games.import.disabled' }));
          return;
        }
      } catch {
        if (stopped.signal.aborted || currentScope.current !== scope) return;
        failures++;
        setView((current) => ({ ...current, error: 'dashboard.games.import.connectionInterrupted' }));
      }
      if (Date.now() >= deadline) {
        setView((current) => ({ ...current, paused: true }));
        return;
      }
      timer = setTimeout(() => void poll(), Math.min(15000, 2000 * (1 + failures)));
    };
    void poll();
    return () => {
      stopped.abort();
      clearTimeout(timer);
    };
  }, [pending, visible, view.open, busy, receipt?.status, refresh, scope, projectId, actions.imports, enabled]);

  const open = () => {
    setView((current) => ({ ...current, scope, open: true }));
    setRefresh((value) => value + 1);
  };
  const close = () => setView((current) => ({ ...current, open: false }));
  const submit = async () => {
    if (!enabled || !userId || !projectId || !file || !form.type || !form.title.trim() || busy || receipt) return;
    const requestScope = scope;
    setView((current) => ({ ...current, error: null, submitting: true }));
    try {
      const attempt = actions.imports.begin(userId, projectId, {
        title: form.title.trim(),
        description: form.description.trim() || null,
        gameType: form.type,
        fileName: file.name,
      });
      setView((current) => ({ ...current, pending: attempt }));
      const result = await actions.imports.submit(attempt, file);
      if (!mounted.current || currentScope.current !== requestScope) return;
      setView((current) => ({
        ...current,
        receipt: result,
        error: result.status === ProcessingStatus.FAILED ? failureKey(result.failureCode) : null,
      }));
      setFile(null);
    } catch (error) {
      if (!mounted.current || currentScope.current !== requestScope) return;
      setView((current) => ({ ...current, error: failureKey(resolvePresentationErrorCode(error)) }));
    } finally {
      if (mounted.current && currentScope.current === requestScope) {
        setView((current) => ({ ...current, submitting: false }));
        setRefresh((value) => value + 1);
      }
    }
  };
  const canStartNew = !busy && (terminal(receipt?.status) || (enabled && !receipt && view.paused));
  const startNew = () => {
    if (!userId || !projectId || !pending || !canStartNew) return;
    try {
      actions.imports.forget(userId, projectId, pending.id);
    } catch {
      setView((current) => ({ ...current, error: 'dashboard.games.import.browserStorageUnavailable' }));
      return;
    }
    setView({ scope, pending: null, receipt: null, error: null, paused: false, submitting: false, open: true });
    setForm(createEmptyDashboardGameForm(gameTypes));
    setFile(null);
  };
  const route = receipt?.resultDefinitionId
    ? actions.resolveManageGameRoute({ type: receipt.gameType, gameTypeId: receipt.resultDefinitionId })
    : null;
  const progress: ImportProgress | null = pending
    ? {
        status: receipt?.status ?? null,
        fileName: pending.fileName,
        failureItemIndex: receipt?.failureItemIndex ?? null,
        paused: view.paused,
        disabled: !enabled,
        refresh: () => setRefresh((value) => value + 1),
        startNew: canStartNew ? startNew : null,
        openResult: route ? () => navigate(route) : null,
      }
    : null;
  return {
    importGameForm: pending
      ? { title: pending.title, description: pending.description ?? '', type: pending.gameType }
      : form,
    importGameFile: visible ? file : null,
    importGameErrorMessage: visible ? view.error : null,
    importProgress: progress,
    importExampleProvider: form.type ? actions.getImportExampleProvider(form.type) : null,
    importAcceptedFileTypes: actions.resolveImportAcceptedFileTypes(form.type),
    isImportGameDialogOpen: visible && view.open,
    isImportingGame: busy,
    handleOpenImportGameDialog: open,
    handleCloseImportGameDialog: close,
    handleImportGame: submit,
    handleImportGameFormChange: (patch: Partial<DashboardGameFormValues>) => {
      if (!pending && !busy) setForm((current) => ({ ...current, ...patch }));
    },
    handleImportGameFileChange: (next: File | null) => {
      if (!busy && !receipt) setFile(next);
    },
  };
}
