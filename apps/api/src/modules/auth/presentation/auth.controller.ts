import { Public } from "./public.decorator";
import { Body, Controller, Headers, Ip, Post, Req, Res, UnauthorizedException, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { IsEmail, IsNotEmpty, IsString, Length, MinLength } from "class-validator";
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

// Debe coincidir con REFRESH_TOKEN_TTL_MS en issue-session.use-case.ts y
// refresh-token.use-case.ts (vida del token en el servidor) — sin `maxAge`
// explícito la cookie es de sesión (el navegador la descarta al cerrarse),
// desalineada con un refresh token que en el servidor sigue vivo 30 días.
// Límite estricto de auth: 5 intentos por minuto y por IP (lo aplica el ThrottlerGuard global).
const AUTH_THROTTLE = { default: { limit: 5, ttl: 60_000 } };

const REFRESH_TOKEN_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

// `secure` depende de NODE_ENV en vez de estar fijo en `true`: sobre HTTP
// local (dev/tests) el navegador descarta silenciosamente una cookie Secure,
// rompiendo la persistencia de sesión tras una recarga completa de página.
// En producción (HTTPS vía Nginx, ver CLAUDE.md sección 8) sí debe ir Secure.
// `path` se deja explícito (aunque "/" ya es el default de Express) para que
// la intención sea auditable sin depender de conocer ese default.
function refreshTokenCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: "/",
    maxAge: REFRESH_TOKEN_COOKIE_MAX_AGE_MS,
  };
}

class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(1)
  password!: string;
}

class ChangePasswordDto {
  @IsString()
  pendingAuthToken!: string;

  // validatePasswordStrength() en ChangePasswordUseCase ya exige mínimo 12 caracteres y lanza
  // su propio error de dominio; no dupliques esa regla aquí con un @MinLength distinto para
  // evitar dos mensajes de error contradictorios para el mismo requisito.
  @IsString()
  newPassword!: string;
}

class EnrollDto {
  @IsString()
  pendingAuthToken!: string;
}

class EnrollConfirmDto {
  @IsString()
  pendingAuthToken!: string;

  @IsString()
  @Length(6, 6)
  code!: string;
}

class VerifyDto {
  @IsString()
  pendingAuthToken!: string;

  // El código puede ser un TOTP de 6 dígitos o un backup code (generateTemporaryPassword():
  // 12 bytes en base64url, longitud variable) — sin @Length fijo.
  @IsString()
  @IsNotEmpty()
  code!: string;
}

class StepUpDto {
  @IsString()
  code!: string;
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
  @Public()
  @Throttle(AUTH_THROTTLE)
  handleLogin(@Body() dto: LoginDto, @Ip() ip: string, @Headers("user-agent") userAgent: string) {
    return this.login.execute({ email: dto.email, password: dto.password }, ip, userAgent);
  }

  @Post("password/change")
  @Public()
  @Throttle(AUTH_THROTTLE)
  handleChangePassword(@Body() dto: ChangePasswordDto, @Ip() ip: string, @Headers("user-agent") userAgent: string) {
    return this.changePassword.execute(dto, ip, userAgent);
  }

  @Post("2fa/enroll")
  @Public()
  @Throttle(AUTH_THROTTLE)
  handleEnroll(@Body() dto: EnrollDto) {
    return this.enrollTotp.execute(dto);
  }

  @Post("2fa/enroll/confirm")
  @Public()
  @Throttle(AUTH_THROTTLE)
  handleEnrollConfirm(
    @Body() dto: EnrollConfirmDto,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.confirmTotpEnrollment.execute(dto, ip, userAgent).then(({ refreshToken, ...body }) => {
      res.cookie("refreshToken", refreshToken, refreshTokenCookieOptions());
      return body;
    });
  }

  @Post("2fa/verify")
  @Public()
  @Throttle(AUTH_THROTTLE)
  handleVerify(
    @Body() dto: VerifyDto,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.verifyTotp.execute(dto, ip, userAgent).then(({ refreshToken, ...body }) => {
      res.cookie("refreshToken", refreshToken, refreshTokenCookieOptions());
      return body;
    });
  }

  @Post("refresh")
  @Public()
  handleRefresh(@Req() req: Request, @Ip() ip: string, @Headers("user-agent") userAgent: string, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies?.refreshToken;
    if (!token) throw new UnauthorizedException("falta la cookie refreshToken");
    return this.refreshTokenUseCase.execute(token, ip, userAgent).then(({ refreshToken, ...body }) => {
      res.cookie("refreshToken", refreshToken, refreshTokenCookieOptions());
      return body;
    });
  }

  @Post("logout")
  @Public()
  async handleLogout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies?.refreshToken;
    if (token) await this.logoutUseCase.execute(token);
    res.clearCookie("refreshToken", { path: "/" });
    return { success: true };
  }

  @Post("sessions/revoke-all")
  @UseGuards(JwtAuthGuard)
  handleRevokeAll(@CurrentUser() actor: AuthenticatedUser) {
    return this.revokeAllSessions.execute(actor.id);
  }

  @Post("step-up/verify")
  @UseGuards(JwtAuthGuard)
  @Throttle(AUTH_THROTTLE)
  handleStepUp(
    @Body() dto: StepUpDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ) {
    return this.stepUpAuth.execute(dto.code, actor.id, ip, userAgent);
  }
}
