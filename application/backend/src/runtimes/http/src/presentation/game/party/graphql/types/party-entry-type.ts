import { Field, ID, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class PartyEntryType {
  @Field(() => ID)
  partyId!: string;

  @Field()
  pin!: string;

  @Field()
  passwordRequired!: boolean;
}
