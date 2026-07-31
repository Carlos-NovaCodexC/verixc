import { Module } from "@nestjs/common";
import { RECENT_WINNERS_REPOSITORY } from "./domain/recent-winners.repository";
import { PrismaRecentWinnersRepository } from "./infrastructure/prisma-recent-winners.repository";
import { ListRecentWinnersUseCase } from "./application/list-recent-winners.use-case";
import { PublicWinnersController } from "./presentation/public-winners.controller";

@Module({
  imports: [],
  controllers: [PublicWinnersController],
  providers: [
    { provide: RECENT_WINNERS_REPOSITORY, useClass: PrismaRecentWinnersRepository },
    ListRecentWinnersUseCase,
  ],
})
export class PublicWinnersModule {}
