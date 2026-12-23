import { type DynamicModule, Module } from '@nestjs/common';
import { type Database, getDrizzleToken } from '@pleey/backend-database/runtime';
import { PartyCoordinationDelivery } from '@pleey/backend-parties/application';
import { CoordinationDeliveryPolicy } from '@pleey/backend-parties/domain';
import { DrizzleCoordinationDelivery, LifecycleRecordMapper } from '@pleey/backend-parties/infrastructure';
import {
  type CoordinationRelayConfiguration,
  CoordinationRelayConfigurationProvider,
  TemporalStartDelivery,
} from '../infrastructure/coordination/temporal-start-delivery.js';

@Module({})
export class CoordinationRelayModule {
  static register(configuration: CoordinationRelayConfiguration): DynamicModule {
    return {
      module: CoordinationRelayModule,
      providers: [
        { provide: CoordinationRelayConfigurationProvider, useValue: configuration },
        {
          provide: PartyCoordinationDelivery,
          inject: [getDrizzleToken()],
          useFactory: (database: Database) =>
            new DrizzleCoordinationDelivery(database, new CoordinationDeliveryPolicy(), new LifecycleRecordMapper()),
        },
        TemporalStartDelivery,
      ],
    };
  }
}
