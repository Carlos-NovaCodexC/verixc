import { PrismaClient } from "@prisma/client";

async function main() {
  const prisma = new PrismaClient();
  try {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña e2e pagos ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    const walletEvent = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento e2e wallet", prizeDescription: "10 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"), selectionMethod: "BLOCKCHAIN",
        digitCount: 2, maxBuyersPerNumber: 5, numberPrice: 2, status: "BORRADOR",
      },
    });
    const paymentEvent = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento e2e pago", prizeDescription: "10 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"), selectionMethod: "BLOCKCHAIN",
        digitCount: 2, maxBuyersPerNumber: 5, numberPrice: 2,
        receivingWalletAddress: "0x1234567890123456789012345678901234567890", status: "ACTIVA",
      },
    });
    const order = await prisma.order.create({
      data: {
        eventId: paymentEvent.id, publicName: "Participante E2E", whatsapp: "+50688887777",
        quantity: 1, unitPrice: 2, totalValue: 2, currency: "USDT_BEP20",
        status: "RESERVADA", expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });
    console.log(
      `fixture creado: campaignId=${campaign.id} walletEventId=${walletEvent.id} orderAccessToken=${order.accessToken}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main();
