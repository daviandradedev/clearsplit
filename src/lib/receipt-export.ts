export type ReceiptLineItem = {
  title: string;
  subtitle: string;
  amountText: string;
  highlight?: boolean;
};

export type ReceiptExportData = {
  brandName: string;
  receiptTitle: string;
  ownerName: string;
  dateText: string;
  billsHeading: string;
  bills: ReceiptLineItem[];
  pixHeading: string;
  pixItems: ReceiptLineItem[];
  totals: Array<{ label: string; value: string; bold?: boolean }>;
  footerNote: string;
  fileBaseName: string;
};

function asciiBytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    bytes[i] = text.charCodeAt(i) & 0xff;
  }
  return bytes;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function buildReceiptPdfBytes(
  jpegBytes: Uint8Array,
  pixelWidth: number,
  pixelHeight: number,
): Uint8Array {
  const ptWidth = Math.round((pixelWidth / 2) * 0.75);
  const ptHeight = Math.round((pixelHeight / 2) * 0.75);

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;

  function push(bytes: Uint8Array) {
    chunks.push(bytes);
    length += bytes.length;
  }

  function pushObject(id: number, body: Uint8Array | string) {
    offsets[id] = length;
    push(asciiBytes(`${id} 0 obj\n`));
    push(typeof body === "string" ? asciiBytes(body) : body);
    push(asciiBytes("\nendobj\n"));
  }

  push(asciiBytes("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n"));
  pushObject(1, "<< /Type /Catalog /Pages 2 0 R >>");
  pushObject(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  pushObject(
    3,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptWidth} ${ptHeight}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
  );

  const imgHeader = asciiBytes(
    `<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
  );
  const imgFooter = asciiBytes("\nendstream");
  pushObject(4, concatBytes([imgHeader, jpegBytes, imgFooter]));

  const streamContent = `q\n${ptWidth} 0 0 ${ptHeight} 0 0 cm\n/Im0 Do\nQ\n`;
  pushObject(
    5,
    `<< /Length ${streamContent.length} >>\nstream\n${streamContent}endstream`,
  );

  const xrefOffset = length;
  const xrefLines = ["xref", "0 6", "0000000000 65535 f "];
  for (let i = 1; i <= 5; i += 1) {
    xrefLines.push(`${String(offsets[i] ?? 0).padStart(10, "0")} 00000 n `);
  }
  push(asciiBytes(`${xrefLines.join("\n")}\n`));
  push(
    asciiBytes(
      `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
    ),
  );

  return concatBytes(chunks);
}

function drawDashedRule(ctx: CanvasRenderingContext2D, x1: number, x2: number, y: number) {
  ctx.save();
  ctx.strokeStyle = "#d4d4cc";
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

function drawScallopEdge(ctx: CanvasRenderingContext2D, width: number, y: number, bg: string) {
  ctx.save();
  ctx.fillStyle = bg;
  const step = 18;
  for (let x = 9; x < width; x += step) {
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

export function renderReceiptCanvas(data: ReceiptExportData): HTMLCanvasElement {
  const scale = 2;
  const cardWidth = 420;
  const outerPad = 24;
  const innerPad = 26;
  const rowHeight = 42;
  const totalRowHeight = 26;

  const billsBlockHeight = data.bills.length > 0 ? 30 + data.bills.length * rowHeight : 0;
  const pixBlockHeight = data.pixItems.length > 0 ? 30 + data.pixItems.length * rowHeight : 0;
  const totalsBlockHeight = 20 + data.totals.length * totalRowHeight;
  const cardHeight = 148 + billsBlockHeight + pixBlockHeight + totalsBlockHeight + 62;

  const canvasWidth = cardWidth + outerPad * 2;
  const canvasHeight = cardHeight + outerPad * 2;

  const canvas = document.createElement("canvas");
  canvas.width = canvasWidth * scale;
  canvas.height = canvasHeight * scale;
  const rawCtx = canvas.getContext("2d");
  if (!rawCtx) return canvas;
  const ctx: CanvasRenderingContext2D = rawCtx;

  ctx.scale(scale, scale);

  const pageBg = "#f3f3ee";
  ctx.fillStyle = pageBg;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  const left = outerPad;
  const top = outerPad;
  const right = left + cardWidth;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(left, top, cardWidth, cardHeight);

  drawScallopEdge(ctx, canvasWidth, top, pageBg);
  drawScallopEdge(ctx, canvasWidth, top + cardHeight, pageBg);

  const centerX = left + cardWidth / 2;
  let y = top + 40;

  ctx.fillStyle = "#eab308";
  ctx.beginPath();
  ctx.arc(centerX, y, 17, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#141413";
  ctx.font = "800 16px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("C", centerX, y + 1);

  y += 32;
  ctx.fillStyle = "#141413";
  ctx.font = "800 13px system-ui, -apple-system, sans-serif";
  ctx.fillText(data.brandName, centerX, y);

  y += 20;
  ctx.fillStyle = "#575752";
  ctx.font = "600 12px system-ui, -apple-system, sans-serif";
  ctx.fillText(data.receiptTitle, centerX, y);

  y += 18;
  ctx.fillStyle = "#767670";
  ctx.font = "500 11px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(`${data.ownerName} · ${data.dateText}`, centerX, y);

  y += 22;
  drawDashedRule(ctx, left + innerPad, right - innerPad, y);

  const textX = left + innerPad;
  const amountX = right - innerPad;
  const maxTitleWidth = cardWidth - innerPad * 2 - 110;

  function drawSection(heading: string, items: ReceiptLineItem[]) {
    if (items.length === 0) return;
    y += 22;
    ctx.textAlign = "left";
    ctx.fillStyle = "#575752";
    ctx.font = "700 10px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(heading.toUpperCase(), textX, y);
    y += 12;

    for (const item of items) {
      y += 16;
      ctx.textAlign = "left";
      ctx.fillStyle = "#141413";
      ctx.font = "700 12.5px system-ui, -apple-system, sans-serif";
      ctx.fillText(truncateText(ctx, item.title, maxTitleWidth), textX, y);

      ctx.textAlign = "right";
      ctx.fillStyle = item.highlight ? "#854d0e" : "#141413";
      ctx.font = "700 12.5px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(item.amountText, amountX, y);

      y += 16;
      ctx.textAlign = "left";
      ctx.fillStyle = "#767670";
      ctx.font = "500 11px system-ui, -apple-system, sans-serif";
      ctx.fillText(truncateText(ctx, item.subtitle, maxTitleWidth + 40), textX, y);
      y += 10;
    }

    y += 8;
    drawDashedRule(ctx, textX, amountX, y);
  }

  drawSection(data.billsHeading, data.bills);
  drawSection(data.pixHeading, data.pixItems);

  y += 14;
  for (const row of data.totals) {
    y += 22;
    ctx.textAlign = "left";
    ctx.fillStyle = row.bold ? "#141413" : "#575752";
    ctx.font = row.bold
      ? "800 13px system-ui, -apple-system, sans-serif"
      : "600 12px system-ui, -apple-system, sans-serif";
    ctx.fillText(row.label, textX, y);

    ctx.textAlign = "right";
    ctx.fillStyle = row.bold ? "#854d0e" : "#141413";
    ctx.font = row.bold
      ? "800 14px ui-monospace, SFMono-Regular, Menlo, monospace"
      : "700 12px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(row.value, amountX, y);
  }

  y += 32;
  ctx.textAlign = "center";
  ctx.fillStyle = "#767670";
  ctx.font = "500 10.5px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(data.footerNote, centerX, y);

  return canvas;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",")[1] ?? "";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function downloadReceiptPng(data: ReceiptExportData): Promise<void> {
  const canvas = renderReceiptCanvas(data);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((result) => resolve(result), "image/png"),
  );
  if (!blob) throw new Error("Unable to render PNG receipt");
  triggerBlobDownload(blob, `${data.fileBaseName}.png`);
}

export async function downloadReceiptPdf(data: ReceiptExportData): Promise<void> {
  const canvas = renderReceiptCanvas(data);
  const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.94);
  const jpegBytes = dataUrlToBytes(jpegDataUrl);
  const pdfBytes = buildReceiptPdfBytes(jpegBytes, canvas.width, canvas.height);
  const pdfCopy = new Uint8Array(pdfBytes.byteLength);
  pdfCopy.set(pdfBytes);
  const blob = new Blob([pdfCopy.buffer], { type: "application/pdf" });
  triggerBlobDownload(blob, `${data.fileBaseName}.pdf`);
}
