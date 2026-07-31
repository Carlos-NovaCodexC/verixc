import PDFDocument from "pdfkit";

export interface AuditPdfParticipant {
  publicName: string;
  numbers: number[];
}

export interface AuditPdfData {
  campaignName: string;
  eventName: string;
  eventDate: Date;
  selectionMethod: "BLOCKCHAIN" | "LOTTERY";
  currency: string;
  numberPrice: number;
  participants: AuditPdfParticipant[];
}

export function generateAuditPdf(data: AuditPdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.fontSize(18).text(data.campaignName, { align: "center" });
    doc.fontSize(14).text(data.eventName, { align: "center" });
    doc.moveDown();
    doc.fontSize(10).text(`Fecha del evento: ${data.eventDate.toLocaleString("es")}`);
    doc.text(`Método de selección: ${data.selectionMethod === "BLOCKCHAIN" ? "Blockchain verificable" : "Lotería oficial"}`);
    doc.text(`Precio por número: ${data.numberPrice} ${data.currency}`);
    doc.moveDown();

    doc.fontSize(12).text("Participantes", { underline: true });
    doc.moveDown(0.5);
    data.participants.forEach((p) => {
      doc.fontSize(10).text(`${p.publicName} — números: ${p.numbers.join(", ")}`);
    });

    doc.moveDown();
    doc.fontSize(9).text(`Generado el ${new Date().toLocaleString("es")} — ${data.participants.length} participante(s).`);
    doc.text(
      "Incluye órdenes creadas antes del cierre de ventas de este evento y aprobadas, " +
      "independientemente de cuándo se validó el pago.",
    );

    doc.end();
  });
}
