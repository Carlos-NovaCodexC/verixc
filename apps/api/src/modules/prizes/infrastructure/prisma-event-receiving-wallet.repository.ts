import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { EventReceivingWallet, NewEventReceivingWallet } from "../domain/event-receiving-wallet";
import { EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";

function toDomain(row: {
  id: string; eventId: string; address: string; label: string | null; isActive: boolean;
  createdByUserId: string | null; createdAt: Date; deactivatedAt: Date | null;
}): EventReceivingWallet {
  return { ...row };
}

@Injectable()
export class PrismaEventReceivingWalletRepository implements EventReceivingWalletRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async listByEvent(eventId: string): Promise<EventReceivingWallet[]> {
    const rows = await this.prisma.eventReceivingWallet.findMany({ where: { eventId }, orderBy: { createdAt: "desc" } });
    return rows.map(toDomain);
  }

  async findById(id: string): Promise<EventReceivingWallet | null> {
    const row = await this.prisma.eventReceivingWallet.findUnique({ where: { id } });
    return row ? toDomain(row) : null;
  }

  async addAndActivate(input: NewEventReceivingWallet): Promise<EventReceivingWallet> {
    return this.prisma.$transaction(async (tx) => {
      // Serializa cambios concurrentes de wallet para el MISMO evento —
      // sin esto, dos requests concurrentes podrían leer "sin wallet
      // activa" antes de que ninguna haya confirmado, y ambas terminar
      // creando su propia fila isActive:true (el índice único parcial
      // de la Tarea 1 actúa como defensa final si esto llegara a pasar).
      await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${input.eventId} FOR UPDATE`;
      await tx.eventReceivingWallet.updateMany({
        where: { eventId: input.eventId, isActive: true },
        data: { isActive: false, deactivatedAt: new Date() },
      });
      const created = await tx.eventReceivingWallet.create({
        data: {
          eventId: input.eventId, address: input.address, label: input.label,
          isActive: true, createdByUserId: input.createdByUserId,
        },
      });
      await tx.event.update({ where: { id: input.eventId }, data: { receivingWalletAddress: input.address } });
      return toDomain(created);
    });
  }

  async activateExisting(id: string, eventId: string): Promise<EventReceivingWallet | null> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${eventId} FOR UPDATE`;
      const target = await tx.eventReceivingWallet.findUnique({ where: { id } });
      if (!target || target.eventId !== eventId) return null;
      await tx.eventReceivingWallet.updateMany({
        where: { eventId, isActive: true },
        data: { isActive: false, deactivatedAt: new Date() },
      });
      const activated = await tx.eventReceivingWallet.update({
        where: { id }, data: { isActive: true, deactivatedAt: null },
      });
      await tx.event.update({ where: { id: eventId }, data: { receivingWalletAddress: activated.address } });
      return toDomain(activated);
    });
  }

  async updateLabel(id: string, label: string | null): Promise<EventReceivingWallet> {
    const updated = await this.prisma.eventReceivingWallet.update({ where: { id }, data: { label } });
    return toDomain(updated);
  }
}
