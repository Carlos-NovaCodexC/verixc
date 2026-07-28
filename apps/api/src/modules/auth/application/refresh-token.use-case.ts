import { randomBytes } from "crypto";
import { Inject, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { AccessTokenService } from "../infrastructure/access-token.service";
import { NOTIFICATION_PORT, NotificationPort } from "../domain/notification.port";
import { REFRESH_TOKEN_REPOSITORY, RefreshTokenRepository } from "../domain/refresh-token.repository";

const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class RefreshTokenUseCase {
  constructor(
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokenRepository: RefreshTokenRepository,
    private readonly accessTokenService: AccessTokenService,
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    @Inject(NOTIFICATION_PORT) private readonly notificationPort: NotificationPort,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(plainToken: string, ip?: string, userAgent?: string): Promise<{ accessToken: string; refreshToken: string }> {
    const tokenHash = hashOpaqueToken(plainToken);
    const stored = await this.refreshTokenRepository.findByTokenHash(tokenHash);
    if (!stored) throw new UnauthorizedException("refresh token desconocido");

    if (stored.revokedAt) {
      await this.refreshTokenRepository.revokeAllForUser(stored.userId);
      const user = await this.userRepository.findById(stored.userId);
      if (user) {
        try {
          await this.notificationPort.sendSecurityAlert({
            type: "REFRESH_TOKEN_REUSE_DETECTED",
            userEmail: user.email,
            occurredAt: new Date(),
          });
        } catch (error) {
          // Un fallo al enviar la alerta de seguridad (p. ej. RESEND_API_KEY ausente/inválida
          // o timeout de red) no debe impedir que se revoquen todas las sesiones, que quede
          // registrado el evento de auditoría inmutable, ni que se rechace la petición: el
          // efecto secundario de seguridad (revocación) ya se aplicó y el flujo debe cerrarse
          // de forma consistente sin depender del éxito de la notificación.
          console.error("Fallo al enviar alerta de seguridad REFRESH_TOKEN_REUSE_DETECTED:", error);
        }
      }
      await this.recordAuditEvent.execute({
        actorUserId: stored.userId,
        action: "REFRESH_TOKEN_REUSE_DETECTED",
        entityType: "User",
        entityId: stored.userId,
        ip,
        userAgent,
      });
      throw new UnauthorizedException("refresh token inválido");
    }

    if (stored.expiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException("refresh token expirado");
    }

    const user = await this.userRepository.findById(stored.userId);
    if (!user) throw new NotFoundException("usuario no encontrado");

    await this.refreshTokenRepository.revoke(stored.id);

    const newPlainToken = randomBytes(32).toString("base64url");
    await this.refreshTokenRepository.create({
      userId: user.id,
      tokenHash: hashOpaqueToken(newPlainToken),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      ip,
      userAgent,
    });

    await this.recordAuditEvent.execute({
      actorUserId: user.id,
      action: "REFRESH_TOKEN_ROTATED",
      entityType: "User",
      entityId: user.id,
      ip,
      userAgent,
    });

    return { accessToken: this.accessTokenService.sign({ sub: user.id, role: user.role }), refreshToken: newPlainToken };
  }
}
