import { parseArgs } from 'node:util';
import {
  type AccountAdministrationCommand,
  AccountAdministrationOperation,
  type AdministratorCredentials,
  type OwnershipConfirmation,
  UserIdentifier,
} from '@pleey/backend-identity/application';
import { readPasswordFile } from './protected-files.js';

export const administrationHelp = `Usage: pleey-admin <command> [options]

Commands: bootstrap, list, create, promote, demote, suspend, reactivate, recover, recover-admin
Routine commands require --admin-email and --password-file (owner-only permissions).
create requires --email, --name and --new-password-file.
Account changes require --user-id. list accepts --offset.
recover and recover-admin require --ownership-verified, --ownership-reference and --recovery-file.
recover-admin is explicit trusted-deployment recovery for an existing administrator.
bootstrap uses Better Auth's bundled CLI and its hidden password prompt.
Use --help for this message. Password values are never accepted as arguments.
`;

type AdministrationCommand =
  | { kind: 'help' }
  | { kind: 'bootstrap'; email?: string; name?: string; yes?: boolean }
  | {
      kind: 'recover-admin';
      userId: ReturnType<UserIdentifier['parse']>;
      ownership: OwnershipConfirmation;
      recoveryFile: string;
    }
  | {
      kind: 'authenticated';
      command: AccountAdministrationCommand;
      recoveryFile?: string;
      credentials: AdministratorCredentials;
    };

export async function parseAdministrationCommand(arguments_: readonly string[]): Promise<AdministrationCommand> {
  const { positionals, values } = parseArgs({
    args: [...arguments_],
    allowPositionals: true,
    strict: true,
    options: {
      help: { type: 'boolean' },
      email: { type: 'string' },
      name: { type: 'string' },
      yes: { type: 'boolean' },
      'admin-email': { type: 'string' },
      'password-file': { type: 'string' },
      'new-password-file': { type: 'string' },
      'user-id': { type: 'string' },
      offset: { type: 'string' },
      'ownership-verified': { type: 'boolean' },
      'ownership-reference': { type: 'string' },
      'recovery-file': { type: 'string' },
    },
  });
  if (values.help) return { kind: 'help' };
  if (positionals.length !== 1) throw new Error('INVALID_ADMINISTRATION_COMMAND');
  const required = (key: keyof typeof values) => {
    const value = values[key];
    if (typeof value !== 'string' || value.length === 0) throw new Error('MISSING_ADMINISTRATION_ARGUMENT');
    return value;
  };
  const operation = positionals[0];
  if (operation === 'bootstrap') return { kind: 'bootstrap', email: values.email, name: values.name, yes: values.yes };
  const ownership: OwnershipConfirmation = {
    confirmed: values['ownership-verified'] === true,
    reference: values['ownership-reference'] ?? '',
  };
  if (operation === 'recover-admin')
    return {
      kind: 'recover-admin',
      recoveryFile: required('recovery-file'),
      userId: new UserIdentifier().parse(required('user-id')),
      ownership,
    };
  const recoveryFile = operation === AccountAdministrationOperation.RECOVER ? required('recovery-file') : undefined;
  let command: AccountAdministrationCommand;
  if (operation === AccountAdministrationOperation.LIST) {
    const raw = values.offset ?? '0';
    const offset = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(offset)) throw new Error('INVALID_OFFSET');
    command = { operation, offset };
  } else if (operation === AccountAdministrationOperation.CREATE) {
    command = {
      operation,
      email: required('email'),
      name: required('name'),
      password: await readPasswordFile(required('new-password-file')),
    };
  } else if (operation === AccountAdministrationOperation.RECOVER) {
    command = { operation, userId: new UserIdentifier().parse(required('user-id')), ownership };
  } else if (
    operation === AccountAdministrationOperation.PROMOTE ||
    operation === AccountAdministrationOperation.DEMOTE ||
    operation === AccountAdministrationOperation.SUSPEND ||
    operation === AccountAdministrationOperation.REACTIVATE
  ) {
    command = {
      operation,
      userId: new UserIdentifier().parse(required('user-id')),
    };
  } else throw new Error('INVALID_ADMINISTRATION_COMMAND');
  return {
    kind: 'authenticated',
    command,
    recoveryFile,
    credentials: { email: required('admin-email'), password: await readPasswordFile(required('password-file')) },
  };
}
