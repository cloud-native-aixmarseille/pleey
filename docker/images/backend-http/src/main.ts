import { launchServingProcess } from "@pleey/backend-bootstrap";
import { loadAppRuntimeConfiguration } from "@pleey/backend-http/configuration";

launchServingProcess({
  http: (environment, capabilities) => {
    const configuration = loadAppRuntimeConfiguration(environment, capabilities);
    return async () => {
      const { createHttpRuntime } = await import("@pleey/backend-http/runtime");
      return createHttpRuntime(configuration);
    };
  },
});
