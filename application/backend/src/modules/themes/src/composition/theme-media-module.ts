import { type DynamicModule, Module, type ModuleMetadata, type Provider } from '@nestjs/common';
import { ThemeMediaPolicy } from '../domain/services/theme-media-policy.js';
import { DrizzleThemeMediaPublication } from '../infrastructure/drizzle-theme-media-publication.js';
import { DrizzleThemeMediaReferences } from '../infrastructure/drizzle-theme-media-references.js';
@Module({})
export class ThemeMediaModule {
  static register(imports: ModuleMetadata['imports'], access: Provider): DynamicModule {
    return {
      module: ThemeMediaModule,
      imports,
      providers: [access, ThemeMediaPolicy, DrizzleThemeMediaPublication, DrizzleThemeMediaReferences],
      exports: [DrizzleThemeMediaPublication, DrizzleThemeMediaReferences],
    };
  }
}
