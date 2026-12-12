import { AppEnvironment } from '@pleey/backend-configuration';

/** Minimal runtime images need Node only; callers pass structured JSON, never a shell expression. */
async function main() {
  const environment = new AppEnvironment();
  const port = environment.has('REALTIME_CONTROL_PORT') ? environment.getPort('REALTIME_CONTROL_PORT') : 3002;
  const [action, payload] = process.argv.slice(2);
  if (action !== 'inspect' && action !== 'lifecycle') throw new Error('INVALID_LIFECYCLE_COMMAND');
  if (action === 'lifecycle' && !payload) throw new Error('LIFECYCLE_INPUT_REQUIRED');
  const response = await fetch(`http://127.0.0.1:${port}${action === 'inspect' ? '/inspect' : '/lifecycle'}`, {
    method: action === 'inspect' ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json' },
    body: action === 'inspect' ? undefined : payload,
    signal: AbortSignal.timeout(20000),
    redirect: 'error',
  });
  if (!response.ok) throw new Error('LIFECYCLE_COMMAND_FAILED');
  const body: unknown = await response.json();
  process.stdout.write(`${JSON.stringify(body)}\n`);
}
void main().catch(() => {
  process.stderr.write('LIFECYCLE_COMMAND_FAILED\n');
  process.exitCode = 1;
});
