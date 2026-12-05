import { launchServingProcess } from "@pleey/backend-bootstrap";
import { loadRealtimeConfiguration } from "@pleey/backend-realtime/configuration";

launchServingProcess({
  realtime: (environment, capabilities, roles) => {
    const configuration = loadRealtimeConfiguration(environment, capabilities);
    return async () => {
      const { createRealtimeRuntime } = await import("@pleey/backend-realtime/runtime");
      return createRealtimeRuntime(configuration, roles.includes("http"));
    };
  },
});
