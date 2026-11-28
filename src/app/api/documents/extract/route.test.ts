import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ExtractionValidationError,
  GeminiTimeoutError,
} from "@/lib/ai/gemini";

const extractInvoiceFromFileMock = vi.fn();
const findFirstDocMock = vi.fn();
const selectFromBankTxMock = vi.fn();
const transactionMock = vi.fn();

vi.mock("@/lib/ai/gemini", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/gemini")>();
  return {
    ...actual,
    extractInvoiceFromFile: (...args: unknown[]) =>
      extractInvoiceFromFileMock(...args),
  };
});

vi.mock("@/db", async () => {
  const schema = await import("@/db/schema");
  return {
    ...schema,
    db: {
      query: {
        documents: {
          findFirst: (...args: unknown[]) => findFirstDocMock(...args),
        },
      },
      select: () => ({
        from: (...args: unknown[]) => selectFromBankTxMock(...args),
      }),
      transaction: (...args: unknown[]) => transactionMock(...args),
    },
  };
});

import { POST } from "./route";

function createUploadRequest(
  content: string,
  fileName: string,
  mimeType: string
): NextRequest {
  const formData = new FormData();
  const file = new File([content], fileName, { type: mimeType });
  formData.append("file", file);

  return new NextRequest("http://localhost:3000/api/documents/extract", {
    method: "POST",
    body: formData,
  });
}

describe("POST /api/documents/extract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unsupported file MIME types with 400", async () => {
    const req = createUploadRequest("hello", "notes.txt", "text/plain");
    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(extractInvoiceFromFileMock).not.toHaveBeenCalled();
  });

  it("returns 409 Conflict when SHA-256 hash already exists in DB", async () => {
    const existingDoc = {
      id: "11111111-1111-4111-8111-111111111101",
      fileName: "eFactura_ANTEL_A-00482910.pdf",
      status: "reconciled",
    };
    findFirstDocMock.mockResolvedValueOnce(existingDoc);

    const req = createUploadRequest(
      "%PDF-1.4 duplicate content",
      "eFactura_ANTEL_A-00482910.pdf",
      "application/pdf"
    );
    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(409);
    expect(json.document).toEqual(existingDoc);
    expect(extractInvoiceFromFileMock).not.toHaveBeenCalled();
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("returns 422 and never writes to DB when Gemini output fails schema validation", async () => {
    findFirstDocMock.mockResolvedValueOnce(null);
    extractInvoiceFromFileMock.mockRejectedValueOnce(
      new ExtractionValidationError("Esquema inválido")
    );

    const req = createUploadRequest(
      "corrupt-image-bytes",
      "scan.jpg",
      "image/jpeg"
    );
    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(422);
    expect(json.code).toBe("EXTRACTION_SCHEMA_INVALID");
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("extracts, validates, reconciles, and persists atomically on success", async () => {
    const createdDocId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const txId = "33333333-3333-4333-8333-333333333301";

    // First call: duplicate check -> null; Second call: fetch created doc -> full doc
    findFirstDocMock
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: createdDocId,
        fileName: "factura_antel.pdf",
        vendorName: "ANTEL",
        rut: "211003420017",
        status: "pending",
        lineItems: [{ description: "Fibra", quantity: "1.000", unitPrice: "12500.00", total: "12500.00" }],
        reconciliations: [
          {
            documentId: createdDocId,
            bankTransactionId: txId,
            matchScore: 0.99,
            status: "suggested",
            reviewedByHuman: false,
          },
        ],
        aiTelemetry: [
          {
            documentId: createdDocId,
            model: "gemini-3.8-flash",
            latencyMs: 950,
            promptTokens: 1200,
            completionTokens: 350,
            estimatedCostUsd: "0.000390",
            humanCorrectionsCount: 0,
          },
        ],
      });

    extractInvoiceFromFileMock.mockResolvedValueOnce({
      invoice: {
        vendorName: "ANTEL",
        rut: "211003420017",
        invoiceNumber: "A-00482910",
        issueDate: "2026-11-05",
        currency: "UYU",
        subtotal: 12500,
        taxRate: 22,
        taxAmount: 2750,
        total: 15250,
        lineItems: [
          {
            description: "Fibra",
            quantity: 1,
            unitPrice: 12500,
            total: 12500,
          },
        ],
        confidence: {
          overall: 0.99,
          rut: 0.99,
          total: 0.99,
        },
      },
      telemetry: {
        model: "gemini-3.8-flash",
        latencyMs: 950,
        promptTokens: 1200,
        completionTokens: 350,
        estimatedCostUsd: 0.00039,
      },
    });

    selectFromBankTxMock.mockResolvedValueOnce([
      {
        id: txId,
        date: "2026-11-06",
        description: "TRANSF BROU ANTEL FACT A-00482910",
        amount: "15250.00",
        currency: "UYU",
        externalRef: "BROU-20261106-884120",
      },
    ]);

    const insertedTables: unknown[] = [];
    transactionMock.mockImplementationOnce(async (cb: (tx: unknown) => Promise<string>) => {
      const tx = {
        insert: vi.fn((table: unknown) => {
          insertedTables.push(table);
          return {
            values: vi.fn(() => ({
              returning: vi.fn().mockResolvedValue([{ id: createdDocId }]),
            })),
          };
        }),
      };
      return cb(tx);
    });

    const req = createUploadRequest(
      "%PDF-1.4 valid antel invoice",
      "factura_antel.pdf",
      "application/pdf"
    );
    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(transactionMock).toHaveBeenCalledTimes(1);
    // 4 tables inserted: documents, lineItems, reconciliations, aiTelemetry
    expect(insertedTables).toHaveLength(4);
    expect(json.document.id).toBe(createdDocId);
    expect(json.validationIssues).toEqual([]);
    expect(json.reconciliationCandidates).toHaveLength(1);
  });

  it("saves incomplete receipts in needs_review instead of returning 422", async () => {
    const createdDocId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

    findFirstDocMock.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: createdDocId,
      fileName: "recibo_cafe.png",
      vendorName: "Café Montevideo",
      rut: "",
      invoiceNumber: "",
      status: "needs_review",
      lineItems: [],
      reconciliations: [],
      aiTelemetry: [],
    });

    extractInvoiceFromFileMock.mockResolvedValueOnce({
      invoice: {
        vendorName: "Café Montevideo",
        rut: "",
        invoiceNumber: "",
        issueDate: "",
        currency: "UYU",
        subtotal: 450,
        taxRate: 0,
        taxAmount: 0,
        total: 450,
        lineItems: [],
        confidence: { overall: 0.65 },
      },
      telemetry: {
        model: "gemini-3.8-flash",
        latencyMs: 800,
        promptTokens: 900,
        completionTokens: 180,
        estimatedCostUsd: 0.000243,
      },
    });

    selectFromBankTxMock.mockResolvedValueOnce([]);

    let insertedDocValues: Record<string, unknown> | undefined;
    transactionMock.mockImplementationOnce(
      async (cb: (tx: unknown) => Promise<string>) => {
        const tx = {
          insert: vi.fn(() => ({
            values: vi.fn((vals: Record<string, unknown>) => {
              if (!insertedDocValues) insertedDocValues = vals;
              return {
                returning: vi.fn().mockResolvedValue([{ id: createdDocId }]),
              };
            }),
          })),
        };
        return cb(tx);
      }
    );

    const req = createUploadRequest(
      "receipt-bytes",
      "recibo_cafe.png",
      "image/png"
    );
    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(insertedDocValues?.status).toBe("needs_review");
    expect(String(insertedDocValues?.issueDate)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const issueCodes = json.validationIssues.map(
      (i: { code: string }) => i.code
    );
    expect(issueCodes).toContain("MISSING_RUT");
    expect(issueCodes).toContain("MISSING_INVOICE_NUMBER");
    expect(issueCodes).toContain("INVALID_ISSUE_DATE");
  });

  it("returns 504 Gateway Timeout when Gemini times out", async () => {
    findFirstDocMock.mockResolvedValueOnce(null);
    extractInvoiceFromFileMock.mockRejectedValueOnce(
      new GeminiTimeoutError(30_000)
    );

    const req = createUploadRequest(
      "slow-pdf-bytes",
      "slow.pdf",
      "application/pdf"
    );
    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(504);
    expect(json.code).toBe("EXTRACTION_TIMEOUT");
    expect(transactionMock).not.toHaveBeenCalled();
  });
});
