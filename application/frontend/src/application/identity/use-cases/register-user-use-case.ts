import { inject, injectable } from 'inversify';
import type { IdentityAccessResult } from '../../../domains/identity/entities/identity-linking';
import { type AuthRepository, AuthRepositoryToken } from '../../../domains/identity/ports/auth-repository';

interface RegisterUserCommand {
  readonly captchaToken: string;
  readonly username: string;
  readonly email: string;
  readonly password: string;
  readonly linkIntentId?: string;
}

@injectable()
export class RegisterUserUseCase {
  constructor(
    @inject(AuthRepositoryToken)
    private readonly authRepository: AuthRepository,
  ) {}

  execute(command: RegisterUserCommand): Promise<IdentityAccessResult> {
    return this.authRepository.register(
      command.username,
      command.email,
      command.password,
      command.captchaToken,
      command.linkIntentId,
    );
  }
}
