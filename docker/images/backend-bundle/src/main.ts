import { launchServingProcess } from "@pleey/backend-bootstrap";
import { loadAppRuntimeConfiguration } from "@pleey/backend-http/configuration";
import { loadRealtimeConfiguration } from "@pleey/backend-realtime/configuration";
import { loadWorkerConfiguration } from "@pleey/backend-worker/configuration";

launchServingProcess({
  http: (environment, capabilities) => {
    const configuration = loadAppRuntimeConfiguration(environment, capabilities);
    return async () => {
      const { createHttpRuntime } = await import("@pleey/backend-http/runtime");
      return createHttpRuntime(configuration);
    };
  },
  realtime: (environment, capabilities, roles) => {
    const configuration = loadRealtimeConfiguration(environment, capabilities);
    return async () => {
      const { createRealtimeRuntime } = await import("@pleey/backend-realtime/runtime");
      return createRealtimeRuntime(configuration, roles.includes("http"));
    };
  },
  worker: (environment, capabilities, roles) => {
    const configuration = loadWorkerConfiguration(environment, capabilities);
    return async () => {
      const { createWorkerRuntime } = await import("@pleey/backend-worker/runtime");
      return createWorkerRuntime(configuration, roles.includes("http"));
    };
  },
});
