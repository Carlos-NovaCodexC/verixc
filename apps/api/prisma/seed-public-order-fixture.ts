import { PrismaClient } from "@prisma/client";

async function main() {
  const prisma = new PrismaClient();
  try {
    const campaign = await prisma.campaign.create({
      data: {
        name: `Campaña e2e pública ${Date.now()}`,
        description: "Campaña de prueba para el camino dorado público",
        currency: "USDT_BEP20",
        rules: "Reglas de prueba",
        status: "ACTIVA",
      },
    });
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id,
        name: "Evento e2e público",
        prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"),
        selectionMethod: "BLOCKCHAIN",
        digitCount: 2,
        maxBuyersPerNumber: 10,
        numberPrice: 2,
        status: "ACTIVA",
      },
    });
    console.log(`fixture creado: campaignId=${campaign.id} eventId=${event.id}`);
  } finally {
    await prisma.$disconnect();
  }
}

main();
