export enum LifecycleRejection {
  STALE_WORKER = 'staleWorkerIncarnation',
  DRAIN_CONFLICT = 'drainOperationConflict',
  TRANSFER_CHANGED = 'transferStateChanged',
  DESTINATION_UNAVAILABLE = 'transferDestinationUnavailable',
  SOURCE_CHANGED = 'transferSourceChanged',
  HANDOVER_PENDING = 'partyHandoverInProgress',
}
