import { Body, Controller, Headers, Ip, Post, Req, Res, UnauthorizedException, UseGuards } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { LoginUseCase } from "../application/login.use-case";
import { ChangePasswordUseCase } from "../application/change-password.use-case";
import { EnrollTotpUseCase } from "../application/enroll-totp.use-case";
import { ConfirmTotpEnrollmentUseCase } from "../application/confirm-totp-enrollment.use-case";
import { VerifyTotpUseCase } from "../application/verify-totp.use-case";
import { RefreshTokenUseCase } from "../application/refresh-token.use-case";
import { LogoutUseCase } from "../application/logout.use-case";
import { RevokeAllSessionsUseCase } from "../application/revoke-all-sessions.use-case";
import { StepUpAuthUseCase } from "../application/step-up-auth.use-case";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { CurrentUser, AuthenticatedUser } from "./current-user.decorator";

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
    private readonly refreshTokenUseCase: RefreshTokenUseCase,
    private readonly logoutUseCase: LogoutUseCase,
    private readonly revokeAllSessions: RevokeAllSessionsUseCase,
    private readonly stepUpAuth: StepUpAuthUseCase,
  ) {}

  @Post("login")
  @UseGuards(ThrottlerGuard)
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
  @UseGuards(ThrottlerGuard)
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

  @Post("refresh")
  handleRefresh(@Req() req: Request, @Ip() ip: string, @Headers("user-agent") userAgent: string, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies?.refreshToken;
    if (!token) throw new UnauthorizedException("falta la cookie refreshToken");
    return this.refreshTokenUseCase.execute(token, ip, userAgent).then(({ refreshToken, ...body }) => {
      res.cookie("refreshToken", refreshToken, { httpOnly: true, secure: true, sameSite: "strict" });
      return body;
    });
  }

  @Post("logout")
  async handleLogout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies?.refreshToken;
    if (token) await this.logoutUseCase.execute(token);
    res.clearCookie("refreshToken");
    return { success: true };
  }

  @Post("sessions/revoke-all")
  @UseGuards(JwtAuthGuard)
  handleRevokeAll(@CurrentUser() actor: AuthenticatedUser) {
    return this.revokeAllSessions.execute(actor.id);
  }

  @Post("step-up/verify")
  @UseGuards(JwtAuthGuard)
  handleStepUp(@Body() dto: { code: string }, @CurrentUser() actor: AuthenticatedUser) {
    return this.stepUpAuth.execute(dto.code, actor.id);
  }
}
