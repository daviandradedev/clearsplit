import { describe, expect, it } from "vitest";
import { buildReceiptPdfBytes } from "@/lib/receipt-export";

describe("receipt PDF builder", () => {
  it("wraps JPEG bytes in a valid PDF 1.4 document with matching xref and dimensions", () => {
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
    const pdfBytes = buildReceiptPdfBytes(fakeJpeg, 936, 1200);
    const pdfText = new TextDecoder("latin1").decode(pdfBytes);

    expect(pdfText.startsWith("%PDF-1.4\n")).toBe(true);
    expect(pdfText).toContain("/Filter /DCTDecode");
    expect(pdfText).toContain("/Width 936 /Height 1200");
    expect(pdfText).toContain("/MediaBox [0 0 351 450]");
    expect(pdfText).toContain("xref\n0 6\n");
    expect(pdfText.trimEnd().endsWith("%%EOF")).toBe(true);
  });
});
