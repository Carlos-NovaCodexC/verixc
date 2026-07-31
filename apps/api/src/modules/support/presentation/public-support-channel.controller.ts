import { Controller, Get, Res } from "@nestjs/common";
import type { Response } from "express";
import { GetActiveSupportChannelUseCase } from "../application/get-active-support-channel.use-case";

@Controller("public/support-channel")
export class PublicSupportChannelController {
  constructor(private readonly getActiveSupportChannel: GetActiveSupportChannelUseCase) {}

  @Get()
  async get(@Res() res: Response) {
    // Nest's ExpressAdapter trata `null` igual que `undefined` (ver `isNil(body)` en
    // reply()) y responde con body vacío sin Content-Type — rompería `.json()` en el
    // cliente cuando no hay canal activo. `@Res()` sin passthrough evita ese colapso y
    // envía el literal JSON `null` real, cumpliendo el contrato `{...} | null` del spec.
    const active = await this.getActiveSupportChannel.execute();
    res.status(200).json(active);
  }
}
