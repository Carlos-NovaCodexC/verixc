import { Body, Controller, Ip, Post, Headers } from "@nestjs/common";
import { LoginUseCase } from "../application/login.use-case";

class LoginDto {
  email!: string;
  password!: string;
}

@Controller("auth")
export class AuthController {
  constructor(private readonly login: LoginUseCase) {}

  @Post("login")
  handleLogin(@Body() dto: LoginDto, @Ip() ip: string, @Headers("user-agent") userAgent: string) {
    return this.login.execute({ email: dto.email, password: dto.password }, ip, userAgent);
  }
}
