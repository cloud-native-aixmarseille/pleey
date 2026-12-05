import type { NodeRequest, NodeResponse } from '@nestjs/platform-node';
import type { NativeAuthentication } from '@pleey/backend-identity/infrastructure';

export function authenticationHttpOptions(auth: NativeAuthentication) {
  return {
    auth,
    bodyParser: { json: { limit: '1mb' }, urlencoded: { enabled: false } },
    middleware(request: NodeRequest, _response: NodeResponse, next: () => void) {
      // Only the adapter's configured proxy trust policy may supply the client address.
      request.headers['x-pleey-client-ip'] = request.ip;
      return next();
    },
  };
}
