import { Inject, Injectable } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { ORDER_REPOSITORY, OrderRepository } from "../domain/order.repository";
import { buildOrdersCsv } from "../domain/orders-csv";

@Injectable()
export class ExportEventOrdersCsvUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(eventId: string, actorUserId: string, ip: string | null, userAgent: string | null): Promise<string> {
    const rows = await this.orderRepository.listForExport(eventId);
    // La exportación contiene datos de contacto: queda constancia de quién la hizo.
    await this.recordAuditEvent.execute({
      actorUserId, action: "ORDERS_EXPORTED", entityType: "Event", entityId: eventId, ip, userAgent, metadata: { rows: rows.length },
    });
    return buildOrdersCsv(rows);
  }
}
