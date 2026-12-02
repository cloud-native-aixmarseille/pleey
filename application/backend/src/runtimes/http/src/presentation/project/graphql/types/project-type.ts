import { Field, ID, ObjectType } from '@nestjs/graphql';
import { PartySettingsType } from '../../../shared/graphql/types/party-settings-type.js';
import { ProjectPermissionsType } from './project-permissions-type.js';

@ObjectType()
export class ProjectType {
  @Field(() => ProjectPermissionsType)
  permissions!: ProjectPermissionsType;

  @Field(() => ID)
  id!: string;

  @Field()
  name!: string;

  @Field(() => String, { nullable: true })
  description!: string | null;

  @Field(() => ID)
  organizationId!: string;

  @Field()
  createdAt!: Date;

  @Field(() => PartySettingsType, { nullable: true })
  defaultPartySettings!: PartySettingsType | null;

  @Field(() => String, { nullable: true })
  defaultThemeId!: string | null;
}
