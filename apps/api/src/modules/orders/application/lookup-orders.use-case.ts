import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { OrderLookupResult } from "../domain/order";
import { ORDER_REPOSITORY, OrderRepository } from "../domain/order.repository";
import { TurnstileVerificationService } from "../infrastructure/turnstile-verification.service";

export interface LookupOrdersInput {
  whatsapp: string;
  hashTail: string;
  captchaToken: string;
  ip: string | null;
  userAgent: string | null;
}

const HASH_TAIL = /^[0-9a-fA-F]{6}$/;

/**
 * "Consultar mis números": el WhatsApp con el que se compró + los últimos 6 caracteres del hash de pago.
 * Devuelve solo apodo, números y estado (nunca contacto). Protegido con CAPTCHA y límite estricto de consultas.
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
    if (!HASH_TAIL.test(input.hashTail)) throw new BadRequestException("el final del hash debe tener 6 caracteres hexadecimales");

    if (!(await this.turnstileVerification.verify(input.captchaToken, input.ip))) throw new BadRequestException("CAPTCHA inválido");

    const orders = await this.orderRepository.findByContactAndHashTail(digits, input.hashTail.toLowerCase());
    await this.recordAuditEvent.execute({
      actorUserId: null, action: "ORDER_LOOKUP", entityType: "Order", entityId: "lookup", ip: input.ip, userAgent: input.userAgent,
      metadata: { found: orders.length },
    });
    return orders;
  }
}
