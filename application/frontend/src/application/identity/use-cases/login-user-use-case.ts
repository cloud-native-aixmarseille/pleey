import { inject, injectable } from 'inversify';
import type { IdentityAccessResult } from '../../../domains/identity/entities/identity-linking';
import { type AuthRepository, AuthRepositoryToken } from '../../../domains/identity/ports/auth-repository';

interface LoginUserCommand {
  readonly email: string;
  readonly password: string;
  readonly linkIntentId?: string;
}

@injectable()
export class LoginUserUseCase {
  constructor(
    @inject(AuthRepositoryToken)
    private readonly authRepository: AuthRepository,
  ) {}

  execute(command: LoginUserCommand): Promise<IdentityAccessResult> {
    return this.authRepository.login(command.email, command.password, command.linkIntentId);
  }
}
