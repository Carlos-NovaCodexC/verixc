import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { HealthController } from "./health/health.controller";
import { PrismaModule } from "./core/prisma/prisma.module";
import { SecurityModule } from "./shared/security/security.module";

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, SecurityModule],
  controllers: [HealthController],
})
export class AppModule {}
