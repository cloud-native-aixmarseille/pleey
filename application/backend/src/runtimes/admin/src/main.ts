import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { AccountAdministrationResultKind } from '@pleey/backend-identity/application';
import { administrationHelp, parseAdministrationCommand } from './administration-command.js';
import { bundledAuthCli } from './bundled-auth-cli.js';
import { openAdministrationContext } from './composition/open-administration-context.js';
import { saveRecoveryFile } from './protected-files.js';

async function main() {
  const command = await parseAdministrationCommand(process.argv.slice(2));
  if (command.kind === 'help') {
    process.stdout.write(administrationHelp);
    return;
  }
  if (command.kind === 'bootstrap') {
    const args = [
      bundledAuthCli(),
      'create-admin',
      '--config',
      require.resolve('@pleey/backend-admin/bootstrap-auth'),
      '--no-email-verified',
    ];
    if (command.email) args.push('--email', command.email);
    if (command.name) args.push('--name', command.name);
    if (command.yes) args.push('--yes');
    const child = spawn(process.execPath, args, { stdio: 'inherit' });
    const stop = () => child.kill('SIGTERM');
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    try {
      const [code] = await once(child, 'exit');
      process.exitCode = typeof code === 'number' ? code : 1;
    } finally {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
    }
    return;
  }
  const cancellation = new AbortController();
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    cancellation.abort();
    deadline ??= setTimeout(() => {
      process.stderr.write('Administration shutdown exceeded its time budget.\n');
      process.exit(1);
    }, 30_000);
    deadline.unref();
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  let context: Awaited<ReturnType<typeof openAdministrationContext>> | undefined;
  try {
    context = await openAdministrationContext();
    cancellation.signal.throwIfAborted();
    const result =
      command.kind === 'recover-admin'
        ? await context.recover.execute(command.userId, command.ownership)
        : await context.manage.execute(command.credentials, command.command);
    cancellation.signal.throwIfAborted();
    if (result.kind === AccountAdministrationResultKind.RECOVERY) {
      if (!command.recoveryFile) throw new Error('RECOVERY_FILE_REQUIRED');
      await saveRecoveryFile(command.recoveryFile, result);
      process.stdout.write(
        'Recovery link saved to the protected file. Share it through the verified private channel.\n',
      );
    } else process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } finally {
    try {
      await context?.close();
    } finally {
      clearTimeout(deadline);
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
    }
  }
}

void main().catch(() => {
  process.stderr.write(
    'Administration command failed. Check arguments, permissions, current account authority and service availability.\n',
  );
  process.exitCode = 1;
});
