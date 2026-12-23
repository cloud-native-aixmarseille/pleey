require('reflect-metadata');
const { Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { AppEnvironment } = require('@pleey/backend-configuration');
const { registerDatabase } = require('@pleey/backend-database/runtime');
const { JobModule, JobClientMode } = require('@pleey/backend-jobs/runtime');
const { AdvancePartyTransferUseCase } = require('@pleey/backend-parties/application');
const { DrizzlePartyTransferPersistence } = require('@pleey/backend-parties/infrastructure');
const { matchMaker } = require('@colyseus/core');
const { loadRealtimeConfiguration } = require('@pleey/backend-realtime/configuration');
const { createRealtimeRuntime } = require('@pleey/backend-realtime/runtime');
const { RealtimeLoadProbe } = require('./realtime-load-probe.cjs');

let context;
let probe;
process.on('message', async (input) => {
  try {
    if (input.type === 'start') {
      const environment = new AppEnvironment(input.environment);
      const configuration = loadRealtimeConfiguration(environment, {
        email: false,
        media: false,
        imports: false,
        captcha: false,
        'distributed-parties': true,
      });
      if (input.direct)
        configuration.realtime.distributed.publicOrigin = `http://127.0.0.1:${configuration.realtime.port}`;
      const runtime = createRealtimeRuntime(configuration, false);
      class TestProcess {}
      Module({
        imports: [
          registerDatabase({
            connectionString: input.databaseUrl,
            maxConnections: input.databaseMaxConnections,
            connectionTimeoutMs: 5000,
            statementTimeoutMs: 5000,
          }),
          JobModule.register({
            mode: JobClientMode.WORKER,
            persistQueueStats: input.persistQueueStats,
            instanceName: input.instanceName,
            requiredQueues: runtime.jobs.requiredQueues,
          }),
          runtime.module,
        ],
      })(TestProcess);
      context = await NestFactory.createApplicationContext(TestProcess, {
        logger: ['error', 'warn'],
        abortOnError: false,
      });
      process.send({ type: 'started' });
    } else if (input.type === 'measure-start') {
      probe = new RealtimeLoadProbe(context);
      await probe.start(input.profilePath, input.traceQueries);
      process.send({ type: 'measurement-started' });
    } else if (input.type === 'measure-stop') {
      const measurements = await probe.stop();
      process.send({ type: 'measurement-stopped', measurements });
    } else if (input.type === 'advance') {
      const transfer = await context.get(AdvancePartyTransferUseCase).execute(input.operation);
      process.send({ type: 'advanced', transfer });
    } else if (input.type === 'cutover') {
      const current = await context.get(DrizzlePartyTransferPersistence).read(input.operation.operationId);
      const transfer = await matchMaker.remoteRoomCall(current.sourceRoomId, 'cutoverParty', [current.id], 5000);
      process.send({ type: 'cutover', transfer });
    } else if (input.type === 'close') {
      await probe?.stop();
      await context?.close();
      process.send({ type: 'closed' });
      process.disconnect();
    }
  } catch (error) {
    process.send({ type: 'failed', message: error.message, stack: error.stack });
  }
});
