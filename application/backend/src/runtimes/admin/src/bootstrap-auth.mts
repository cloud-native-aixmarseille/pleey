import type { NativeAccountAdministration } from '@pleey/backend-identity/infrastructure';
import { openAdministrationContext } from './composition/open-administration-context.js';

// Loaded only by the bundled official CLI. It owns this short-lived child process.
const context = await openAdministrationContext();
export const auth: NativeAccountAdministration['authentication'] = context.accounts.authentication;
process.once('SIGTERM', () => {
  void context.close().finally(() => process.exit(143));
});
process.once('SIGINT', () => {
  void context.close().finally(() => process.exit(130));
});
