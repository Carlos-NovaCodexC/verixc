import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, UnprocessableEntityException } from "@nestjs/common";
import Decimal from "decimal.js";
import { ethers } from "ethers";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { BscNetwork, getTokenContractAddress } from "../../payments/domain/token-registry";
import { BscRpcClient } from "../../payments/infrastructure/bsc-rpc.client";
import { PrizeDelivery } from "../domain/prize-delivery";
import { PRIZE_DELIVERY_REPOSITORY, PrizeDeliveryRepository } from "../domain/prize-delivery.repository";
import { EVENT_DRAW_WINNER_LIST_REPOSITORY, EventDrawWinnerListRepository } from "../domain/event-draw-winner-list.repository";

export interface RegisterPrizeDeliveryInput {
  campaignId: string;
  eventId: string;
  eventDrawWinnerId: string;
  destinationWallet: string;
  deliveryTxHash: string;
  deliveredAt: Date;
  actorUserId: string;
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class RegisterPrizeDeliveryUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_DRAW_WINNER_LIST_REPOSITORY) private readonly winnerListRepository: EventDrawWinnerListRepository,
    @Inject(PRIZE_DELIVERY_REPOSITORY) private readonly prizeDeliveryRepository: PrizeDeliveryRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
    private readonly bscRpcClient: BscRpcClient,
  ) {}

  async execute(input: RegisterPrizeDeliveryInput): Promise<PrizeDelivery> {
    const event = await this.eventRepository.findById(input.eventId);
    if (!event || event.campaignId !== input.campaignId) throw new NotFoundException("evento no encontrado");

    const winner = await this.winnerListRepository.findById(input.eventDrawWinnerId);
    if (!winner || winner.eventId !== input.eventId) throw new NotFoundException("ganador no encontrado");

    if (!ethers.isAddress(input.destinationWallet)) throw new BadRequestException("dirección de wallet destino inválida");

    const existing = await this.prizeDeliveryRepository.findByEventDrawWinnerId(input.eventDrawWinnerId);
    if (existing) throw new ConflictException("ya se registró la entrega de este premio y no puede modificarse");

    // Un mismo hash no puede respaldar dos entregas (también lo garantiza la base de datos).
    if (await this.prizeDeliveryRepository.findByTxHash(input.deliveryTxHash)) {
      throw new ConflictException("este hash de transacción ya se usó en otra entrega");
    }

    if (!event.prizeAmount || !event.prizeCurrency) {
      throw new ConflictException("el evento no tiene monto de premio definido: complétalo antes de registrar la entrega");
    }

    // Verificación on-chain obligatoria: sin una transferencia real y finalizada no se registra nada.
    const network: BscNetwork = process.env.BSC_NETWORK === "mainnet" ? "mainnet" : "testnet";
    const destinationWallet = ethers.getAddress(input.destinationWallet);
    const expectedToken = getTokenContractAddress(event.prizeCurrency, network);
    const transfer = await this.bscRpcClient.getConfirmedTransfer(input.deliveryTxHash, { to: destinationWallet, tokenContract: expectedToken });

    const fail = async (reason: string, message: string, extra: Record<string, unknown> = {}): Promise<never> => {
      await this.recordAuditEvent.execute({
        actorUserId: input.actorUserId, action: "PRIZE_DELIVERY_VERIFICATION_FAILED", entityType: "Event", entityId: input.eventId,
        ip: input.ip, userAgent: input.userAgent,
        metadata: { eventDrawWinnerId: input.eventDrawWinnerId, deliveryTxHash: input.deliveryTxHash, reason, ...extra },
      });
      throw new UnprocessableEntityException(message);
    };

    if (transfer.kind === "not-found") return fail("not-found", "no se encontró la transacción en la blockchain");
    if (transfer.kind === "pending-finality") {
      throw new ConflictException("la transacción aún no está finalizada en BNB Smart Chain; intenta de nuevo en unos minutos");
    }
    if (transfer.kind === "anomaly") {
      return fail("anomaly", "los proveedores de blockchain no coinciden entre sí; intenta de nuevo más tarde", {
        ankrSummary: transfer.ankrSummary, chainstackSummary: transfer.chainstackSummary,
      });
    }
    if (transfer.to.toLowerCase() !== destinationWallet.toLowerCase()) {
      return fail("wrong-wallet", "la transferencia no fue a la wallet destino indicada", { actualTo: transfer.to });
    }
    if (transfer.tokenContract.toLowerCase() !== expectedToken.toLowerCase()) {
      return fail("wrong-token", `el token de la transferencia no es ${event.prizeCurrency}`, { actualToken: transfer.tokenContract });
    }
    if (transfer.amount.lt(new Decimal(event.prizeAmount))) {
      return fail("amount-too-low", `el monto transferido (${transfer.amount.toString()}) es menor al premio (${event.prizeAmount})`, {
        actualAmount: transfer.amount.toString(),
      });
    }

    const created = await this.prizeDeliveryRepository.create({
      eventDrawWinnerId: input.eventDrawWinnerId,
      destinationWallet,
      deliveryTxHash: input.deliveryTxHash,
      deliveredAt: input.deliveredAt,
      registeredByUserId: input.actorUserId,
      verifiedBlockNumber: transfer.blockNumber,
      verifiedAmount: transfer.amount.toFixed(18).replace(/\.?0+$/, ""),
      verifiedTokenContract: transfer.tokenContract,
    });

    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId, action: "PRIZE_DELIVERY_REGISTERED", entityType: "Event", entityId: input.eventId,
      ip: input.ip, userAgent: input.userAgent,
      metadata: {
        eventDrawWinnerId: input.eventDrawWinnerId, orderId: winner.orderId,
        destinationWallet: created.destinationWallet, deliveryTxHash: created.deliveryTxHash,
        deliveredAt: created.deliveredAt.toISOString(),
        verifiedBlockNumber: transfer.blockNumber.toString(), verifiedAmount: transfer.amount.toString(),
      },
    });

    return created;
  }
}
