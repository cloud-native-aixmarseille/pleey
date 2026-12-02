/**
 * Register User DTO
 * Data Transfer Object for user registration
 */
export interface RegisterUserDto {
  captchaToken: string;

  username: string;

  email: string;

  password: string;
}
