import type { ServerResponse } from 'node:http';
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';

@Catch()
export class FleetErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(FleetErrorFilter.name);
  catch(error: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<ServerResponse>();
    const status = error instanceof HttpException ? error.getStatus() : 503;
    if (status >= 500) this.logger.warn('FLEET_LIFECYCLE_DEFERRED');
    response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(JSON.stringify({ error: 'FLEET_LIFECYCLE_UNAVAILABLE' }));
  }
}
