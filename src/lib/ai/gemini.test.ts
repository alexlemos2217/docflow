import { beforeEach, describe, expect, it, vi } from "vitest";

const generateContentMock = vi.fn();

vi.mock("@google/genai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@google/genai")>();
  return {
    ...actual,
    GoogleGenAI: vi.fn().mockImplementation(() => ({
      models: {
        generateContent: generateContentMock,
      },
    })),
  };
});

import {
  ExtractionValidationError,
  GEMINI_MODEL,
  GeminiTimeoutError,
  estimateGeminiCostUsd,
  extractInvoiceFromFile,
} from "./gemini";

const VALID_INVOICE_PAYLOAD = {
  vendorName: "ANTEL - Administración Nacional de Telecomunicaciones",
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
      description: "Fibra Empresarial Dedicada",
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
};

describe("Gemini invoice extraction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY = "test-api-key";
  });

  it("uses gemini-3.8-flash as default model", () => {
    expect(GEMINI_MODEL).toBe("gemini-3.8-flash");
  });

  it("extracts and validates a structured invoice with telemetry", async () => {
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify(VALID_INVOICE_PAYLOAD),
      usageMetadata: {
        promptTokenCount: 1500,
        candidatesTokenCount: 400,
      },
    });

    const buffer = Buffer.from("%PDF-1.4 fake invoice bytes");
    const result = await extractInvoiceFromFile(buffer, "application/pdf");

    expect(generateContentMock).toHaveBeenCalledTimes(1);
    const callArgs = generateContentMock.mock.calls[0][0];
    expect(callArgs.model).toBe(GEMINI_MODEL);
    expect(callArgs.config.responseMimeType).toBe("application/json");
    expect(callArgs.config.thinkingConfig).toEqual({
      thinkingLevel: "MINIMAL",
    });
    expect(callArgs.config.abortSignal).toBeInstanceOf(AbortSignal);
    expect(callArgs.contents[0].parts[1].inlineData).toEqual({
      data: buffer.toString("base64"),
      mimeType: "application/pdf",
    });

    expect(result.invoice.vendorName).toBe(VALID_INVOICE_PAYLOAD.vendorName);
    expect(result.invoice.total).toBe(15250);
    expect(result.invoice.lineItems).toHaveLength(1);
    expect(result.telemetry.model).toBe(GEMINI_MODEL);
    expect(result.telemetry.promptTokens).toBe(1500);
    expect(result.telemetry.completionTokens).toBe(400);
    expect(result.telemetry.latencyMs).toBeGreaterThanOrEqual(1);
    expect(result.telemetry.estimatedCostUsd).toBe(
      estimateGeminiCostUsd(1500, 400)
    );
  });

  it("throws ExtractionValidationError when Gemini returns malformed JSON", async () => {
    generateContentMock.mockResolvedValueOnce({
      text: "{ not valid json",
      usageMetadata: {
        promptTokenCount: 1000,
        candidatesTokenCount: 50,
      },
    });

    await expect(
      extractInvoiceFromFile(Buffer.from("img"), "image/png")
    ).rejects.toBeInstanceOf(ExtractionValidationError);
  });

  it("throws ExtractionValidationError when JSON fails ExtractedInvoiceSchema", async () => {
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        vendorName: "Proveedor X",
        rut: "211003420017",
        invoiceNumber: "A-1",
        issueDate: "05/11/2026", // invalid format (must be YYYY-MM-DD)
        currency: "UYU",
        subtotal: -100, // invalid negative number
        taxRate: 22,
        taxAmount: 22,
        total: 122,
      }),
      usageMetadata: {
        promptTokenCount: 900,
        candidatesTokenCount: 120,
      },
    });

    await expect(
      extractInvoiceFromFile(Buffer.from("img"), "image/jpeg")
    ).rejects.toBeInstanceOf(ExtractionValidationError);
  });

  it("accepts partial receipt payloads with safe defaults for HITL review", async () => {
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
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
      }),
      usageMetadata: {
        promptTokenCount: 800,
        candidatesTokenCount: 150,
      },
    });

    const result = await extractInvoiceFromFile(
      Buffer.from("receipt-img"),
      "image/png"
    );
    expect(result.invoice.vendorName).toBe("Café Montevideo");
    expect(result.invoice.rut).toBe("");
    expect(result.invoice.invoiceNumber).toBe("");
    expect(result.invoice.taxAmount).toBe(0);
    expect(result.invoice.total).toBe(450);
  });

  it("aborts and throws GeminiTimeoutError when Gemini exceeds timeout", async () => {
    generateContentMock.mockImplementationOnce(
      () => new Promise(() => {}) // never resolves
    );

    await expect(
      extractInvoiceFromFile(Buffer.from("pdf"), "application/pdf", 25)
    ).rejects.toBeInstanceOf(GeminiTimeoutError);
  });
});
