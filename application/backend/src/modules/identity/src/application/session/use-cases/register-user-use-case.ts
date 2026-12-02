import { Inject, Injectable } from '@nestjs/common';
import { CaptchaAction } from '@pleey/domain/identity';
import { PasswordTooShortError, UserAlreadyExistsError } from '../../../domain/errors/index.js';
import type { UserRepository } from '../../../domain/ports/user.repository.js';
import { UserRepositoryProvider } from '../../../domain/ports/user.repository.js';
import { PasswordService } from '../../../domain/services/password-service.js';
import { UserAvatarService } from '../../../domain/services/user-avatar-service.js';
import type { UserProfileSnapshot } from '../../../domain/types/user-profile-snapshot.js';
import { type CaptchaPort, CaptchaPortProvider } from '../../captcha/ports/captcha.port.js';
import type { RegisterUserDto } from '../dto/register-user-dto.js';
import {
  type DefaultWorkspaceProvisioning,
  DefaultWorkspaceProvisioningProvider,
} from '../ports/default-workspace-provisioning.js';

/**
 * Register User Use Case
 * Handles user registration logic
 */
@Injectable()
export class RegisterUserUseCase {
  constructor(
    @Inject(UserRepositoryProvider)
    private readonly userRepository: UserRepository,
    private readonly passwordService: PasswordService,
    private readonly userAvatarService: UserAvatarService,
    @Inject(DefaultWorkspaceProvisioningProvider)
    private readonly defaultWorkspaceService: DefaultWorkspaceProvisioning,
    @Inject(CaptchaPortProvider) private readonly captcha: CaptchaPort,
  ) {}

  async execute(dto: RegisterUserDto, peer: string): Promise<UserProfileSnapshot> {
    await this.captcha.verify(CaptchaAction.SIGNUP, dto.captchaToken, peer);
    // Check if user already exists
    const exists = await this.userRepository.exists(dto.email, dto.username);
    if (exists) {
      throw new UserAlreadyExistsError({
        email: dto.email,
        username: dto.username,
      });
    }

    // Validate password strength
    if (!this.passwordService.isValidPassword(dto.password)) {
      throw new PasswordTooShortError({ passwordLength: dto.password.length });
    }

    // Hash password
    const hashedPassword = await this.passwordService.hash(dto.password);

    // Generate random avatar
    const avatar = this.userAvatarService.generateAvatar();

    // Create user
    const created = await this.userRepository.create(dto.username, dto.email, hashedPassword, avatar);

    await this.defaultWorkspaceService.ensure(created.id);

    return created.toProfileSnapshot();
  }
}
