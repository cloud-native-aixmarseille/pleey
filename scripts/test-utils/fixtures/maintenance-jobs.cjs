// Executed via stdin inside the disposable worker image in both platform rehearsals.
const load = require("node:module").createRequire(require.resolve("@pleey/backend-worker/runtime"));
const { AppEnvironment } = load("@pleey/backend-configuration");
const { readDatabaseConfiguration } = load("@pleey/backend-database/configuration");
const { createDatabase } = load("@pleey/backend-database/runtime");
const { createJobClient, JobClientMode } = load("@pleey/backend-jobs/runtime");
const { IDENTITY_MAINTENANCE_QUEUE: queue } = load("@pleey/backend-identity/infrastructure");

async function exercise(action) {
  const database = createDatabase({ ...readDatabaseConfiguration(new AppEnvironment()), maxConnections: 1 });
  const jobs = createJobClient(database, { mode: JobClientMode.PRODUCER, instanceName: "qualification-maintenance" });
  const send = async (singletonKey, options = {}) => {
    const id = await jobs.send(queue, { version: 1 }, { singletonKey, ...options });
    if (!id) throw new Error("Missing qualification delivery");
    return id;
  };
  try {
    await jobs.start();
    switch (action) {
      case "hold":
        await jobs.pauseQueue(queue);
        for (let index = 0; index < 12; index++) await send(`qualification-${index}`);
        break;
      case "resume":
        await jobs.resumeQueue(queue);
        break;
      case "restore": {
        const active = await send("restore-active", {
          priority: 100,
          expireInSeconds: 5,
          retryLimit: 2,
          retryDelay: 0,
        });
        const [claimed] = await jobs.fetch(queue);
        if (claimed?.id !== active) throw new Error("Missing native claim");
        const pending = await send("restore-queued");
        process.stdout.write(JSON.stringify([active, pending]));
        break;
      }
      default:
        throw new Error("Unknown qualification action");
    }
  } finally {
    await jobs.stop();
    await database.$client.end();
  }
}

exercise(process.argv[2]).catch(() => {
  process.stderr.write("Maintenance queue qualification failed.\n");
  process.exitCode = 1;
});
