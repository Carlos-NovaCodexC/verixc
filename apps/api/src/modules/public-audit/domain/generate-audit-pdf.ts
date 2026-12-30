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
  // Regla A+B: lista congelada comprometida antes del sorteo.
  frozen?: {
    numbers: number[];
    numbersSha256: string;
    digitCount: number;
    closeAt: Date;
    freezeAt: Date;
    excludedOrdersCount: number;
  };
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

    if (data.frozen) {
      const f = data.frozen;
      doc.moveDown();
      doc.fontSize(12).text("Regla del sorteo (A + B)", { underline: true });
      doc.fontSize(9).text(
        "Bloque: el primero de BNB Smart Chain (número más bajo) con timestamp >= la hora del sorteo, usado solo cuando está finalizado. " +
        "Ganador: posición SHA256(hashDelBloque + eventId) mod N en la lista congelada de N números vendidos, ordenada de menor a mayor (base 0).",
      );
      doc.moveDown(0.5);
      doc.fontSize(12).text("Lista congelada", { underline: true });
      doc.fontSize(9).text(`Cierre de compras: ${f.closeAt.toISOString()}`);
      doc.text(`Congelamiento: ${f.freezeAt.toISOString()}`);
      doc.text(`N (números vendidos): ${f.numbers.length}`);
      doc.text(`Órdenes excluidas (a devolución): ${f.excludedOrdersCount}`);
      doc.text(`SHA256 de la lista ("n1,n2,..."): ${f.numbersSha256}`);
      doc.font("Courier").text(f.numbers.map((n) => String(n).padStart(f.digitCount, "0")).join(", "));
      doc.font("Helvetica");
    }

    doc.moveDown();
    doc.fontSize(9).text(`Generado el ${new Date().toLocaleString("es")} — ${data.participants.length} participante(s).`);
    doc.text(
      data.frozen
        ? "Incluye únicamente las órdenes ya aprobadas al momento del congelamiento (10 min antes del sorteo). " +
          "Las órdenes con pago aún sin aprobar a ese momento quedaron excluidas y se devuelven."
        : "Incluye órdenes creadas antes del cierre de ventas de este evento y aprobadas, " +
          "independientemente de cuándo se validó el pago.",
    );

    doc.end();
  });
}
