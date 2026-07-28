import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { memoryStorage } from "multer";
import { IsIn, IsNotEmpty, IsString, MaxLength } from "class-validator";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { CampaignStatus } from "../domain/campaign";
import { ChangeCampaignStatusUseCase } from "../application/change-campaign-status.use-case";
import { CreateCampaignUseCase } from "../application/create-campaign.use-case";
import { DeleteCampaignUseCase } from "../application/delete-campaign.use-case";
import { GetCampaignUseCase } from "../application/get-campaign.use-case";
import { ListCampaignsUseCase } from "../application/list-campaigns.use-case";
import { UpdateCampaignUseCase } from "../application/update-campaign.use-case";
import { UploadCampaignImageUseCase } from "../application/upload-campaign-image.use-case";

class CampaignBodyDto {
  @IsString() @IsNotEmpty() @MaxLength(200) name!: string;
  @IsString() @IsNotEmpty() description!: string;
  @IsIn(["USDT_BEP20", "USDC_BEP20"]) currency!: "USDT_BEP20" | "USDC_BEP20";
  @IsString() @IsNotEmpty() rules!: string;
}

class ChangeCampaignStatusDto {
  @IsIn(["BORRADOR", "ACTIVA", "FINALIZADA", "CANCELADA"]) status!: CampaignStatus;
}

@Controller("campaigns")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN)
export class CampaignsController {
  constructor(
    private readonly createCampaign: CreateCampaignUseCase,
    private readonly updateCampaign: UpdateCampaignUseCase,
    private readonly changeCampaignStatus: ChangeCampaignStatusUseCase,
    private readonly listCampaigns: ListCampaignsUseCase,
    private readonly getCampaign: GetCampaignUseCase,
    private readonly deleteCampaign: DeleteCampaignUseCase,
    private readonly uploadCampaignImage: UploadCampaignImageUseCase,
  ) {}

  @Get()
  list() {
    return this.listCampaigns.execute();
  }

  @Post()
  create(@Body() dto: CampaignBodyDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.createCampaign.execute(dto, actor.id);
  }

  @Get(":id")
  get(@Param("id") id: string) {
    return this.getCampaign.execute(id);
  }

  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: CampaignBodyDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.updateCampaign.execute(id, dto, actor.id);
  }

  @Patch(":id/status")
  changeStatus(
    @Param("id") id: string,
    @Body() dto: ChangeCampaignStatusDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.changeCampaignStatus.execute(id, dto.status, actor.id);
  }

  @Delete(":id")
  delete(@Param("id") id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.deleteCampaign.execute(id, actor.id);
  }

  @Post(":id/image")
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } }))
  uploadImage(
    @Param("id") id: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.uploadCampaignImage.execute(id, file.buffer, actor.id);
  }
}
