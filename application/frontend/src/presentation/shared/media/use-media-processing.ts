import { MediaProcessingErrorCode, MediaProcessingPurpose } from '@pleey/domain/media';
import { ProcessingStatus } from '@pleey/domain/processing';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type {
  MediaSubmission,
  MediaSubmissionTarget,
  PendingMedia,
} from '../../../domains/media/ports/media-submissions';
import { useAuth } from '../../identity/contexts/auth-context';
import { useWorkspaceDependencies } from '../../workspace/shared/contexts/workspace-dependencies-context';
import { useCapabilities } from '../contexts/capabilities-context';
import { resolvePresentationErrorCode } from '../errors/resolve-presentation-error-message';

const terminal = (status: ProcessingStatus | undefined) =>
  status === ProcessingStatus.SUCCEEDED || status === ProcessingStatus.FAILED;
function failureKey(code: string | null) {
  if (code === MediaProcessingErrorCode.CONFLICT) return 'shared.processing.conflict';
  if (code === MediaProcessingErrorCode.INVALID_INPUT) return 'shared.processing.invalid';
  if (code === MediaProcessingErrorCode.ACCESS_REVOKED) return 'shared.processing.accessRevoked';
  if (code === MediaProcessingErrorCode.SUPERSEDED) return 'shared.processing.superseded';
  return 'shared.processing.failed';
}
interface View {
  readonly scope: string;
  readonly pending: PendingMedia | null;
  readonly receipt: MediaSubmission | null;
  readonly sending: boolean;
  readonly paused: boolean;
  readonly error: string | null;
}
export function useMediaProcessing(context: string, target: MediaSubmissionTarget) {
  const { identity } = useAuth();
  const { media: enabled } = useCapabilities();
  const { mediaRecovery } = useWorkspaceDependencies();
  const userId = identity?.userId ?? '';
  const targetId = target.purpose === MediaProcessingPurpose.QUESTION ? target.questionId : target.organizationId;
  const scope = `${identity?.sessionId ?? ''}:${userId}:${context}:${target.purpose}:${targetId}`;
  const current = useRef(scope);
  current.current = scope;
  const mounted = useRef(false);
  const [view, setView] = useState<View>({
    scope,
    pending: null,
    receipt: null,
    sending: false,
    paused: false,
    error: null,
  });
  const [refresh, setRefresh] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const visible = view.scope === scope;
  const pending = visible ? view.pending : null;
  const receipt = visible ? view.receipt : null;
  const sending = visible && view.sending;
  const invalid = visible && file !== null && !mediaRecovery.accepts(target.purpose, file);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const restore = useEffectEvent(() => {
    return userId ? mediaRecovery.pending(userId, context, target) : null;
  });
  useEffect(() => {
    let pending: PendingMedia | null = null;
    let error: string | null = null;
    try {
      pending = restore();
    } catch {
      error = 'shared.processing.storageUnavailable';
    }
    setView({ scope, pending, receipt: null, sending: false, paused: false, error });
    setFile(null);
  }, [scope, mediaRecovery]);
  useEffect(() => {
    if (!pending || sending || terminal(receipt?.status)) return;
    const stopped = new AbortController();
    const deadline = Date.now() + 300000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    const poll = async () => {
      try {
        const result = await mediaRecovery.inspect(
          pending.id,
          AbortSignal.any([stopped.signal, AbortSignal.timeout(15000)]),
        );
        if (stopped.signal.aborted || current.current !== scope) return;
        if (!result) {
          setView((value) => ({ ...value, paused: true, error: 'shared.processing.notAccepted' }));
          return;
        }
        if (
          result.purpose !== pending.target.purpose ||
          (pending.target.purpose === MediaProcessingPurpose.QUESTION
            ? result.questionId !== pending.target.questionId
            : result.organizationId !== pending.target.organizationId)
        )
          return;
        failures = 0;
        setView((value) => ({
          ...value,
          receipt: result,
          paused: false,
          error: result.status === ProcessingStatus.FAILED ? failureKey(result.failureCode) : null,
        }));
        if (terminal(result.status)) return;
        if (!enabled) {
          setView((value) => ({ ...value, paused: true, error: 'shared.processing.disabled' }));
          return;
        }
      } catch {
        if (stopped.signal.aborted || current.current !== scope) return;
        failures++;
        setView((value) => ({ ...value, error: 'shared.processing.connectionInterrupted' }));
      }
      if (Date.now() >= deadline) {
        setView((value) => ({ ...value, paused: true }));
        return;
      }
      timer = setTimeout(() => void poll(), Math.min(15000, 2000 * (1 + failures)));
    };
    void poll();
    return () => {
      stopped.abort();
      clearTimeout(timer);
    };
  }, [pending, sending, receipt?.status, refresh, scope, enabled, mediaRecovery]);
  const submit = async () => {
    if (!enabled || !userId || !file || invalid || sending || receipt) return;
    setView((value) => ({ ...value, sending: true, error: null }));
    let attempt: PendingMedia;
    try {
      attempt = mediaRecovery.begin(userId, context, target, file.name);
    } catch {
      setView((value) => ({ ...value, sending: false, error: 'shared.processing.storageUnavailable' }));
      return;
    }
    setView((value) => ({ ...value, pending: attempt }));
    try {
      const result = await mediaRecovery.submit(attempt, file);
      if (!mounted.current || current.current !== scope) return;
      setView((value) => ({
        ...value,
        receipt: result,
        error:
          terminal(result.status) && result.status === ProcessingStatus.FAILED ? failureKey(result.failureCode) : null,
      }));
      setFile(null);
    } catch (error) {
      if (!mounted.current || current.current !== scope) return;
      const code = resolvePresentationErrorCode(error);
      setView((value) => ({
        ...value,
        error: code ? failureKey(code) : 'shared.processing.connectionInterrupted',
      }));
    } finally {
      if (mounted.current && current.current === scope) {
        setView((value) => ({ ...value, sending: false }));
        setRefresh((value) => value + 1);
      }
    }
  };
  const startNew = () => {
    if (!pending || !terminal(receipt?.status)) return;
    try {
      mediaRecovery.forget(userId, context, target, pending.id);
      setView({ scope, pending: null, receipt: null, sending: false, paused: false, error: null });
      setFile(null);
    } catch {
      setView((value) => ({ ...value, error: 'shared.processing.storageUnavailable' }));
    }
  };
  return {
    pending,
    receipt,
    sending,
    invalid,
    file: visible ? file : null,
    error: visible ? view.error : null,
    paused: visible && view.paused,
    enabled,
    submit,
    startNew,
    refresh: () => setRefresh((value) => value + 1),
    select: (next: File | null) => {
      if (!sending && !receipt) setFile(next);
    },
  };
}
