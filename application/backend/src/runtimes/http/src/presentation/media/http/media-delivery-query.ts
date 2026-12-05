import { MediaDeliveryScope } from '@pleey/domain/media';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';
export class MediaDeliveryQuery {
  @IsOptional() @IsEnum(MediaDeliveryScope) scope: MediaDeliveryScope = MediaDeliveryScope.QUESTION;
  @IsOptional() @IsUUID() partyId?: string;
}
