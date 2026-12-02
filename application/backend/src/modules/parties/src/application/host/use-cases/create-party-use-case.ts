import { randomInt } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { PasswordService } from '@pleey/backend-identity/api';
import { ThemeSelectionService } from '@pleey/backend-themes/api';
import { OrganizationAuthorization } from '@pleey/backend-workspaces/api';
import type { PartyPin } from '@pleey/domain/party';
import { GameNotFoundError } from '../../../domain/errors/index.js';
import { InvalidPrivatePartyPasswordError } from '../../../domain/errors/invalid-private-party-password.error.js';
import { PartyPinGenerationFailedError } from '../../../domain/errors/party-pin-generation-failed.error.js';
import { PinAlreadyInUseError } from '../../../domain/errors/pin-already-in-use.error.js';
import type { PartySummary } from '../../../domain/shared/entities/party-summary.js';
import { PartySettingsResolver } from '../../../domain/shared/services/party-settings-resolver.js';
import { GamePermissionResolver } from '../../management/services/game-permission-resolver.js';
import type { CreatePartyDto } from '../../shared/dto/create-party.dto.js';
import { PartyManagementPort } from '../../shared/ports/party-management.port.js';
import { PartyPinIdentifier } from '../../shared/services/identifiers/party-pin-identifier.js';
import { BroadcastPartyObservationUseCase } from '../../shared/use-cases/broadcast-party-observation-use-case.js';

@Injectable()
export class CreatePartyUseCase {
  private static readonly MAX_PIN_GENERATION_ATTEMPTS = 10;

  constructor(
    @Inject(PartyManagementPort)
    private readonly partyManagement: PartyManagementPort,
    private readonly membershipAccess: OrganizationAuthorization,
    private readonly gamePermissionResolver: GamePermissionResolver,
    private readonly broadcastPartyObservationUseCase: BroadcastPartyObservationUseCase,
    private readonly partySettingsResolver: PartySettingsResolver,
    private readonly partyPinIdentifier: PartyPinIdentifier,
    @Inject(PasswordService)
    private readonly passwordService: Pick<PasswordService, 'hash' | 'isValidPassword'>,
    private readonly themeSelection: ThemeSelectionService,
  ) {}

  async execute(input: CreatePartyDto): Promise<PartySummary> {
    const managedGame = await this.partyManagement.findManagedGame(input.gameId);
    if (!managedGame) {
      throw new GameNotFoundError({ gameId: input.gameId });
    }

    const membership = await this.membershipAccess.isMember(managedGame.organizationId, input.hostUserId);
    if (!membership) {
      throw new GameNotFoundError({
        gameId: input.gameId,
        organizationId: managedGame.organizationId,
        userId: input.hostUserId,
      });
    }

    await this.gamePermissionResolver.assertCanCreateParty({
      gameId: input.gameId,
      hostUserId: input.hostUserId,
    });

    const privatePartyPassword = input.privatePartyPassword?.trim();

    if (
      privatePartyPassword !== undefined &&
      privatePartyPassword.length > 0 &&
      !this.passwordService.isValidPassword(privatePartyPassword)
    ) {
      throw new InvalidPrivatePartyPasswordError({
        gameId: input.gameId,
        hostUserId: input.hostUserId,
        privatePartyPasswordLength: privatePartyPassword.length,
      });
    }

    const privatePartyPasswordHash =
      privatePartyPassword && privatePartyPassword.length > 0
        ? await this.passwordService.hash(privatePartyPassword)
        : undefined;
    const settings = this.partySettingsResolver.resolve({
      organizationDefaultSettings: managedGame.organizationDefaultSettings,
      projectDefaultSettings: managedGame.projectDefaultSettings,
      settingsOverride: input.settingsOverride,
    });
    const themeDocument = await this.themeSelection.resolve(managedGame.organizationId, {
      organizationDefaultThemeId: managedGame.organizationDefaultThemeId,
      projectDefaultThemeId: managedGame.projectDefaultThemeId,
      themeIdOverride: input.themeIdOverride,
    });

    for (let attempt = 0; attempt < CreatePartyUseCase.MAX_PIN_GENERATION_ATTEMPTS; attempt += 1) {
      try {
        const party = await this.partyManagement.createParty({
          gameId: input.gameId,
          hostUserId: input.hostUserId,
          pin: this.generatePin(),
          privatePartyPasswordHash,
          settings,
          themeDocument,
        });

        await this.broadcastPartyObservationUseCase.broadcastIfPresent({
          partyId: party.partyId,
        });

        return party;
      } catch (error) {
        if (error instanceof PinAlreadyInUseError) {
          continue;
        }

        throw error;
      }
    }

    throw new PartyPinGenerationFailedError({
      attempts: CreatePartyUseCase.MAX_PIN_GENERATION_ATTEMPTS,
      gameId: input.gameId,
      hostUserId: input.hostUserId,
    });
  }

  private generatePin(): PartyPin {
    return this.partyPinIdentifier.parse(String(randomInt(100000, 1_000_000)));
  }
}
