import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { OrderStatus } from "../../orders/domain/order";
import { ORDER_REPOSITORY, OrderRepository } from "../../orders/domain/order.repository";
import { PAYMENT_REPOSITORY, PaymentRepository } from "../domain/payment.repository";

const REVIEWABLE_STATUSES: OrderStatus[] = ["REQUIERE_REVISION", "RECHAZADA", "PAGO_EN_VERIFICACION"];

export interface ReviewPaymentInput {
  orderId: string;
  decision: "APROBADA" | "RECHAZADA";
  note: string | null;
  actorUserId: string;
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class ReviewPaymentUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    @Inject(PAYMENT_REPOSITORY) private readonly paymentRepository: PaymentRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: ReviewPaymentInput): Promise<void> {
    const order = await this.orderRepository.findById(input.orderId);
    if (!order) throw new NotFoundException("orden no encontrada");
    if (!REVIEWABLE_STATUSES.includes(order.status)) {
      throw new ConflictException("esta orden no está en un estado que admita revisión manual de pago");
    }
    if (input.decision === "RECHAZADA" && !input.note) {
      throw new BadRequestException("se requiere un motivo para rechazar manualmente un pago");
    }

    if (input.decision === "APROBADA") {
      const result = await this.paymentRepository.approveReviewedPayment(input.orderId, input.note);
      if (result.status === "not-reviewable") throw new ConflictException("la orden cambió de estado y ya no admite revisión manual");
      if (result.status === "numbers-taken") {
        await this.recordAuditEvent.execute({
          actorUserId: input.actorUserId, action: "PAYMENT_APPROVAL_BLOCKED_NUMBERS_TAKEN", entityType: "Order", entityId: input.orderId,
          ip: input.ip, userAgent: input.userAgent, metadata: { from: order.status, to: "EXCLUIDA_DEVOLUCION", numbers: result.numbers },
        });
        throw new ConflictException(
          `No se aprobó: los números ${result.numbers.join(", ")} ya fueron tomados por otra persona. La orden quedó en la cola de devoluciones para devolver el pago.`,
        );
      }
    } else {
      const applied = await this.paymentRepository.reviewPayment(input.orderId, input.decision, input.note);
      if (!applied) throw new ConflictException("la orden cambió de estado y ya no admite revisión manual");
    }

    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId,
      action: "PAYMENT_MANUALLY_REVIEWED",
      entityType: "Order",
      entityId: input.orderId,
      ip: input.ip,
      userAgent: input.userAgent,
      metadata: { from: order.status, to: input.decision, note: input.note },
    });
  }
}
