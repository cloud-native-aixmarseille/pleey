import { launchServingProcess } from "@pleey/backend-bootstrap";
import { loadFleetConfiguration } from "@pleey/backend-fleet-control/configuration";

launchServingProcess({
  "fleet-control": (environment, capabilities) => {
    const configuration = loadFleetConfiguration(environment, capabilities);
    return async () => {
      const { createFleetRuntime } = await import("@pleey/backend-fleet-control/runtime");
      return createFleetRuntime(configuration);
    };
  },
});
