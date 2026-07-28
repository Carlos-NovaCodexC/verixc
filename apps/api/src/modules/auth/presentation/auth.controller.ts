import { Body, Controller, Ip, Post, Headers } from "@nestjs/common";
import { LoginUseCase } from "../application/login.use-case";
import { ChangePasswordUseCase } from "../application/change-password.use-case";

class LoginDto {
  email!: string;
  password!: string;
}

@Controller("auth")
export class AuthController {
  constructor(private readonly login: LoginUseCase, private readonly changePassword: ChangePasswordUseCase) {}

  @Post("login")
  handleLogin(@Body() dto: LoginDto, @Ip() ip: string, @Headers("user-agent") userAgent: string) {
    return this.login.execute({ email: dto.email, password: dto.password }, ip, userAgent);
  }

  @Post("password/change")
  handleChangePassword(@Body() dto: { pendingAuthToken: string; newPassword: string }) {
    return this.changePassword.execute(dto);
  }
}
