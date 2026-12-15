const { AsyncLocalStorage } = require('node:async_hooks');
const { writeFile } = require('node:fs/promises');
const { Session } = require('node:inspector');
const { monitorEventLoopDelay, performance } = require('node:perf_hooks');
const { promisify } = require('node:util');
const { getDrizzleToken } = require('@pleey/backend-database/runtime');
const { PartyRoomDependenciesProvider } = require('../../../../dist/infrastructure/realtime-server.js');
const { PartyRoom } = require('../../../../dist/rooms/party-room.js');

/** Test-only native measurements around the same running composition; no public debug endpoint. */
class RealtimeLoadProbe {
  constructor(context) {
    this.dependencies = context.get(PartyRoomDependenciesProvider);
    this.pool = context.get(getDrizzleToken()).$client;
    this.lag = monitorEventLoopDelay({ resolution: 10 });
    this.answers = [];
    this.arrivals = new Map();
    this.publications = [];
    this.attachments = [];
    this.authentication = [];
    this.activations = [];
    this.admissions = [];
    this.readiness = [];
    this.resumptions = [];
    this.poolWaits = [];
    this.queries = new Map();
    this.clients = new WeakSet();
    this.restore = [];
    this.maximumPoolWaiters = 0;
    this.lifecycle = new Map();
  }

  async start(profilePath, traceQueries = false) {
    if (traceQueries) this.queryContext = new AsyncLocalStorage();
    const connect = this.pool.connect.bind(this.pool);
    this.pool.connect = (...args) => {
      if (args.length) return connect(...args);
      const started = performance.now();
      return connect().then((client) => {
        const duration = performance.now() - started;
        this.poolWaits.push({ duration, size: 1 });
        const batch = this.queryContext?.getStore();
        if (batch) batch.poolWaitMs += duration;
        if ((profilePath || traceQueries) && !this.clients.has(client)) {
          this.clients.add(client);
          const query = client.query.bind(client);
          client.query = (...parameters) => {
            const text = parameters[0]?.text ?? parameters[0];
            const category =
              typeof text === 'string'
                ? `${text.trim().split(/\s/)[0]}:${text.match(/(?:from|into|update)\s+"?(\w+)/i)?.[1] ?? ''}`
                : 'native';
            const samples = this.queries.get(category) ?? [];
            this.queries.set(category, samples);
            const trace = this.queryContext?.getStore()?.queries;
            const before = performance.now();
            const result = query(...parameters);
            if (typeof result?.finally !== 'function') return result;
            return result.finally(() => {
              const duration = performance.now() - before;
              samples.push({ duration, size: 1 });
              trace?.push({ category, duration });
            });
          };
          this.restore.push(() => {
            client.query = query;
          });
        }
        return client;
      });
    };
    this.restore.push(() => {
      this.pool.connect = connect;
    });
    const lanePrototype = Object.getPrototypeOf(this.dependencies.lanes.create());
    const runBatched = lanePrototype.runBatched;
    const arrivals = this.arrivals;
    lanePrototype.runBatched = function (input, ...parameters) {
      if (input.authority && input.roundExecutionId) {
        const key = `${input.authority.partyId}:${input.roundExecutionId}`;
        const arrival = arrivals.get(key) ?? {
          partyId: input.authority.partyId,
          roundExecutionId: input.roundExecutionId,
          times: [],
        };
        arrival.times.push(Date.now());
        arrivals.set(key, arrival);
      }
      return runBatched.call(this, input, ...parameters);
    };
    this.restore.push(() => {
      lanePrototype.runBatched = runBatched;
    });
    this.measure(
      this.dependencies.answers,
      'acceptBatch',
      this.answers,
      (inputs) => inputs.length,
      (inputs) => inputs[0]?.authority.partyId,
    );
    this.measure(
      this.dependencies.publication,
      'publish',
      this.publications,
      (room) => room.clients.length,
      (room) => room.state.common.partyId,
    );
    this.measure(this.dependencies.attachment, 'execute', this.attachments, () => 1);
    this.measure(this.dependencies.sessions, 'authenticate', this.authentication, () => 1);
    this.measure(this.dependencies.activation, 'activate', this.activations, () => 1);
    this.measure(this.dependencies.attachment.admission, 'attachBatch', this.admissions, (inputs) => inputs.length);
    if (this.dependencies.distributed) {
      this.measure(
        this.dependencies.distributed.readiness,
        'confirm',
        this.readiness,
        (_authority, inputs) => inputs.length,
      );
      this.measure(this.dependencies.distributed.transfers, 'resume', this.resumptions, () => 1);
    }
    for (const method of ['cutoverParty', 'activateParty', 'resumeTransferredParty', 'disposeTransferredParty']) {
      const original = PartyRoom.prototype[method];
      const records = this.lifecycle;
      PartyRoom.prototype[method] = async function (operationId, ...parameters) {
        const beganAt = Date.now();
        const result = await original.call(this, operationId, ...parameters);
        const key = `${operationId}:${method}`;
        if (!records.has(key) && (method !== 'resumeTransferredParty' || result?.resumeAfterMs === null))
          records.set(key, { operationId, method, beganAt, endedAt: Date.now() });
        return result;
      };
      this.restore.push(() => {
        PartyRoom.prototype[method] = original;
      });
    }
    this.sample = setInterval(() => {
      this.maximumPoolWaiters = Math.max(this.maximumPoolWaiters, this.pool.waitingCount);
    }, 10);
    this.lag.enable();
    this.started = performance.now();
    this.cpu = process.cpuUsage();
    this.loop = performance.eventLoopUtilization();
    if (profilePath) {
      this.profilePath = profilePath;
      this.session = new Session();
      this.session.connect();
      this.post = promisify(this.session.post.bind(this.session));
      await this.post('Profiler.enable');
      await this.post('Profiler.start');
    }
  }

  measure(target, method, samples, size, partyId) {
    const original = target[method];
    target[method] = async (...input) => {
      const started = performance.now();
      const beganAt = Date.now();
      const trace =
        this.queryContext && target === this.dependencies.answers ? { queries: [], poolWaitMs: 0 } : undefined;
      try {
        if (trace) return await this.queryContext.run(trace, () => original.apply(target, input));
        return await original.apply(target, input);
      } finally {
        samples.push({
          duration: performance.now() - started,
          size: size(...input),
          ...(partyId ? { beganAt, partyId: partyId(input[0]) } : {}),
          ...trace,
        });
      }
    };
    this.restore.push(() => {
      target[method] = original;
    });
  }

  async stop() {
    if (this.result) return this.result;
    clearInterval(this.sample);
    this.lag.disable();
    for (const restore of this.restore) restore();
    this.queryContext?.disable();
    const cpu = process.cpuUsage(this.cpu);
    const summarize = (samples) => {
      const sorted = samples.map((sample) => sample.duration).sort((a, b) => a - b);
      return {
        calls: samples.length,
        items: samples.reduce((sum, sample) => sum + sample.size, 0),
        maximumBatch: Math.max(0, ...samples.map((sample) => sample.size)),
        totalMs: sorted.reduce((sum, duration) => sum + duration, 0),
        p50Ms: sorted[Math.ceil(sorted.length * 0.5) - 1],
        p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
        p99Ms: sorted[Math.ceil(sorted.length * 0.99) - 1],
      };
    };
    this.result = {
      elapsedMs: performance.now() - this.started,
      cpuMs: (cpu.user + cpu.system) / 1000,
      eventLoop: { ...performance.eventLoopUtilization(this.loop), p99DelayMs: this.lag.percentile(99) / 1e6 },
      pool: { maximumConnections: this.pool.options.max, maximumWaiters: this.maximumPoolWaiters },
      poolWait: summarize(this.poolWaits),
      queries: Object.fromEntries([...this.queries].map(([category, samples]) => [category, summarize(samples)])),
      persistence: summarize(this.answers),
      publication: summarize(this.publications),
      persistenceTimeline: this.answers,
      answerArrivals: [...this.arrivals.values()].map(({ times, ...round }) => ({
        ...round,
        count: times.length,
        first: times[0],
        last: times.at(-1),
        p95Ms: times[Math.ceil(times.length * 0.95) - 1] - times[0],
      })),
      publicationTimeline: this.publications,
      attachment: summarize(this.attachments),
      authentication: summarize(this.authentication),
      activation: summarize(this.activations),
      admission: summarize(this.admissions),
      readiness: summarize(this.readiness),
      resumption: summarize(this.resumptions),
      lifecycle: [...this.lifecycle.values()],
    };
    if (this.session) {
      try {
        const { profile } = await this.post('Profiler.stop');
        await writeFile(this.profilePath, JSON.stringify(profile));
      } finally {
        this.session.disconnect();
      }
    }
    return this.result;
  }
}

module.exports = { RealtimeLoadProbe };
