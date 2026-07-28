import { Body, Controller, Ip, Post, Headers, Res } from "@nestjs/common";
import type { Response } from "express";
import { LoginUseCase } from "../application/login.use-case";
import { ChangePasswordUseCase } from "../application/change-password.use-case";
import { EnrollTotpUseCase } from "../application/enroll-totp.use-case";
import { ConfirmTotpEnrollmentUseCase } from "../application/confirm-totp-enrollment.use-case";
import { VerifyTotpUseCase } from "../application/verify-totp.use-case";

class LoginDto {
  email!: string;
  password!: string;
}

@Controller("auth")
export class AuthController {
  constructor(
    private readonly login: LoginUseCase,
    private readonly changePassword: ChangePasswordUseCase,
    private readonly enrollTotp: EnrollTotpUseCase,
    private readonly confirmTotpEnrollment: ConfirmTotpEnrollmentUseCase,
    private readonly verifyTotp: VerifyTotpUseCase,
  ) {}

  @Post("login")
  handleLogin(@Body() dto: LoginDto, @Ip() ip: string, @Headers("user-agent") userAgent: string) {
    return this.login.execute({ email: dto.email, password: dto.password }, ip, userAgent);
  }

  @Post("password/change")
  handleChangePassword(@Body() dto: { pendingAuthToken: string; newPassword: string }) {
    return this.changePassword.execute(dto);
  }

  @Post("2fa/enroll")
  handleEnroll(@Body() dto: { pendingAuthToken: string }) {
    return this.enrollTotp.execute(dto);
  }

  @Post("2fa/enroll/confirm")
  handleEnrollConfirm(@Body() dto: { pendingAuthToken: string; code: string }, @Res({ passthrough: true }) res: Response) {
    return this.confirmTotpEnrollment.execute(dto).then(({ refreshToken, ...body }) => {
      res.cookie("refreshToken", refreshToken, { httpOnly: true, secure: true, sameSite: "strict" });
      return body;
    });
  }

  @Post("2fa/verify")
  handleVerify(
    @Body() dto: { pendingAuthToken: string; code: string },
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.verifyTotp.execute(dto, ip, userAgent).then(({ refreshToken, ...body }) => {
      res.cookie("refreshToken", refreshToken, { httpOnly: true, secure: true, sameSite: "strict" });
      return body;
    });
  }
}
