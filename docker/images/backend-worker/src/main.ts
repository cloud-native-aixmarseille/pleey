import { launchServingProcess } from "@pleey/backend-bootstrap";
import { loadWorkerConfiguration } from "@pleey/backend-worker/configuration";

launchServingProcess({
  worker: (environment, capabilities, roles) => {
    const configuration = loadWorkerConfiguration(environment, capabilities);
    return async () => {
      const { createWorkerRuntime } = await import("@pleey/backend-worker/runtime");
      return createWorkerRuntime(configuration, roles.includes("http"));
    };
  },
});
