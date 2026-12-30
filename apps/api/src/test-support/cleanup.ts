import { PrismaClient } from "@prisma/client";

/**
 * Borra una campaña de prueba y TODO lo que depende de ella, en orden de FK.
 * Order -> Event y EventDrawWinner -> Order son RESTRICT, así que un
 * `campaign.delete` directo falla siempre. A diferencia del patrón antiguo
 * (`.catch(() => undefined)`), aquí un error de limpieza NO se silencia:
 * si queda basura, el test debe fallar para que se note.
 */
export async function deleteCampaignCascade(prisma: PrismaClient, campaignId: string): Promise<void> {
  const events = await prisma.event.findMany({ where: { campaignId }, select: { id: true } });
  const eventIds = events.map((e) => e.id);
  await prisma.$transaction(async (tx) => {
    // PrizeDelivery y EventDrawWinner cuelgan de EventDraw (cascade) pero EventDrawWinner -> Order es RESTRICT.
    await tx.eventDrawWinner.deleteMany({ where: { eventDraw: { eventId: { in: eventIds } } } });
    await tx.eventDraw.deleteMany({ where: { eventId: { in: eventIds } } });
    await tx.order.deleteMany({ where: { eventId: { in: eventIds } } });
    await tx.campaign.delete({ where: { id: campaignId } });
  });
}
