import { Module } from '@nestjs/common';
import { DrizzlePartyMediaReferences } from '../infrastructure/drizzle-party-media-references.js';
@Module({ providers: [DrizzlePartyMediaReferences], exports: [DrizzlePartyMediaReferences] })
export class PartyMediaReferencesModule {}
