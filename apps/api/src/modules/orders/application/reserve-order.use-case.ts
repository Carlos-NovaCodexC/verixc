import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { CAMPAIGN_REPOSITORY, CampaignRepository } from "../../campaigns/domain/campaign.repository";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { OrderWithNumbers, validateNumberInRange, validateOrderQuantity } from "../domain/order";
import { ORDER_REPOSITORY, OrderRepository } from "../domain/order.repository";
import { TurnstileVerificationService } from "../infrastructure/turnstile-verification.service";

export interface ReserveOrderExecuteInput {
  eventId: string;
  numbers: number[];
  publicName: string;
  whatsapp: string;
  telegram: string | null;
  captchaToken: string;
  ip: string | null;
  userAgent: string | null;
}

const DEFAULT_RESERVATION_MINUTES = 15;

@Injectable()
export class ReserveOrderUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaignRepository: CampaignRepository,
    private readonly turnstileVerification: TurnstileVerificationService,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: ReserveOrderExecuteInput): Promise<OrderWithNumbers> {
    const event = await this.eventRepository.findById(input.eventId);
    if (!event) throw new NotFoundException("evento no encontrado");
    if (event.status !== "ACTIVA") throw new ConflictException("el evento no está activo");

    const salesCutoffAt = new Date(event.eventDate.getTime() - event.salesCutoffMinutes * 60_000);
    if (new Date() >= salesCutoffAt) throw new ConflictException("las ventas para este evento ya cerraron");

    validateOrderQuantity(input.numbers);
    for (const number of input.numbers) validateNumberInRange(number, event.digitCount);

    const captchaValid = await this.turnstileVerification.verify(input.captchaToken, input.ip);
    if (!captchaValid) throw new BadRequestException("CAPTCHA inválido");

    const campaign = await this.campaignRepository.findById(event.campaignId);
    if (!campaign) throw new NotFoundException("campaña no encontrada");

    const result = await this.orderRepository.reserveOrder({
      eventId: input.eventId,
      numbers: input.numbers,
      maxBuyersPerNumber: event.maxBuyersPerNumber,
      publicName: input.publicName,
      whatsapp: input.whatsapp,
      telegram: input.telegram,
      unitPrice: event.numberPrice,
      currency: campaign.currency,
      // La reserva nunca vive más allá del cierre de ventas: así, al cerrar, ya no queda nada pendiente de pago.
      expiresAt: new Date(Math.min(Date.now() + this.reservationMinutes() * 60_000, salesCutoffAt.getTime())),
      ip: input.ip,
      userAgent: input.userAgent,
    });

    if (result.status === "unavailable") {
      throw new ConflictException({ message: "números no disponibles", numbers: result.numbers });
    }

    if (result.status === "busy") {
      throw new ConflictException("hay demasiadas reservas al mismo tiempo para este monto, intenta de nuevo en unos minutos");
    }

    await this.recordAuditEvent.execute({
      actorUserId: null,
      action: "ORDER_CREATED",
      entityType: "Order",
      entityId: result.order.id,
      ip: input.ip,
      userAgent: input.userAgent,
      metadata: { eventId: input.eventId, numbers: input.numbers },
    });

    return result.order;
  }

  private reservationMinutes(): number {
    const raw = process.env.ORDER_RESERVATION_MINUTES;
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_RESERVATION_MINUTES;
  }
}
