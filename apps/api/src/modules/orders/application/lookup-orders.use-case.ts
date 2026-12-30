import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { OrderLookupResult } from "../domain/order";
import { ORDER_REPOSITORY, OrderRepository } from "../domain/order.repository";
import { TurnstileVerificationService } from "../infrastructure/turnstile-verification.service";

export interface LookupOrdersInput {
  whatsapp: string;
  captchaToken: string;
  ip: string | null;
  userAgent: string | null;
}

/**
 * "Consultar mis números": solo con el WhatsApp con el que se compró (decisión de Carlos: muchas personas
 * pierden el hash). Como el WhatsApp no es un secreto, la respuesta es mínima: evento, números, estado y fecha.
 * Sin enlaces de orden, montos, hashes ni nombres. Protegido con CAPTCHA y límite estricto de consultas.
 */
@Injectable()
export class LookupOrdersUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    private readonly turnstileVerification: TurnstileVerificationService,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: LookupOrdersInput): Promise<OrderLookupResult[]> {
    const digits = input.whatsapp.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15) throw new BadRequestException("WhatsApp inválido");

    if (!(await this.turnstileVerification.verify(input.captchaToken, input.ip))) throw new BadRequestException("CAPTCHA inválido");

    const orders = await this.orderRepository.findByContact(digits);
    await this.recordAuditEvent.execute({
      actorUserId: null, action: "ORDER_LOOKUP", entityType: "Order", entityId: "lookup", ip: input.ip, userAgent: input.userAgent,
      metadata: { found: orders.length },
    });
    return orders;
  }
}
