import { type DynamicModule, Module } from '@nestjs/common';
import { type Capabilities, CapabilitiesProvider } from '../contracts/capabilities.js';

@Module({})
export class CapabilityModule {
  static register(snapshot: Capabilities): DynamicModule {
    return {
      module: CapabilityModule,
      global: true,
      providers: [{ provide: CapabilitiesProvider, useValue: snapshot }],
      exports: [CapabilitiesProvider],
    };
  }
}
