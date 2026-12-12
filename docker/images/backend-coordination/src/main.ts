import { launchServingProcess } from "@pleey/backend-bootstrap";
import { loadCoordinationConfiguration } from "@pleey/backend-coordination/configuration";

launchServingProcess({
  coordination: (environment, capabilities) => {
    const configuration = loadCoordinationConfiguration(environment, capabilities);
    return async () => {
      const { createCoordinationRuntime } = await import("@pleey/backend-coordination/runtime");
      return createCoordinationRuntime(configuration);
    };
  },
});
