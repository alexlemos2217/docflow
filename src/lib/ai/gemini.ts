import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Schema,
  type ThinkingConfig,
} from "@google/genai";
import {
  ExtractedInvoiceSchema,
  type ExtractedInvoice,
} from "@/domain/schemas";

export const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
export const GEMINI_TIMEOUT_MS = 30_000;

// Approximate Flash-tier pricing per 1M tokens (USD)
const INPUT_COST_PER_MILLION_USD = 0.15;
const OUTPUT_COST_PER_MILLION_USD = 0.6;

export interface ExtractionTelemetry {
  model: string;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
}

export interface InvoiceExtractionResult {
  invoice: ExtractedInvoice;
  telemetry: ExtractionTelemetry;
}

export class ExtractionValidationError extends Error {
  public readonly causeDetail?: unknown;

  constructor(message: string, causeDetail?: unknown) {
    super(message);
    this.name = "ExtractionValidationError";
    this.causeDetail = causeDetail;
  }
}

export class GeminiTimeoutError extends Error {
  constructor(timeoutMs: number = GEMINI_TIMEOUT_MS) {
    super(
      `Tiempo de espera agotado (${Math.round(timeoutMs / 1000)}s) al esperar respuesta de Gemini (${GEMINI_MODEL}).`
    );
    this.name = "GeminiTimeoutError";
  }
}

const GEMINI_INVOICE_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    vendorName: { type: Type.STRING },
    rut: { type: Type.STRING },
    invoiceNumber: { type: Type.STRING },
    issueDate: {
      type: Type.STRING,
      description: "Fecha de emisión en formato ISO YYYY-MM-DD o cadena vacía si no figura",
    },
    currency: {
      type: Type.STRING,
      description: "Código de moneda ISO 4217 (ej: UYU, USD)",
    },
    subtotal: { type: Type.NUMBER },
    taxRate: {
      type: Type.NUMBER,
      description: "Porcentaje de IVA (ej: 22, 10, 0)",
    },
    taxAmount: { type: Type.NUMBER },
    total: { type: Type.NUMBER },
    lineItems: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          description: { type: Type.STRING },
          quantity: { type: Type.NUMBER },
          unitPrice: { type: Type.NUMBER },
          total: { type: Type.NUMBER },
        },
        required: ["description", "quantity", "unitPrice", "total"],
      },
    },
    confidence: {
      type: Type.OBJECT,
      properties: {
        overall: { type: Type.NUMBER },
        vendorName: { type: Type.NUMBER },
        rut: { type: Type.NUMBER },
        invoiceNumber: { type: Type.NUMBER },
        issueDate: { type: Type.NUMBER },
        subtotal: { type: Type.NUMBER },
        taxRate: { type: Type.NUMBER },
        taxAmount: { type: Type.NUMBER },
        total: { type: Type.NUMBER },
      },
    },
  },
  required: [
    "vendorName",
    "rut",
    "invoiceNumber",
    "issueDate",
    "currency",
    "subtotal",
    "taxRate",
    "taxAmount",
    "total",
    "lineItems",
    "confidence",
  ],
};

const EXTRACTION_PROMPT = `Eres un motor de extracción contable especializado en facturas, e-Facturas y recibos de Uruguay (DGI).
Extrae todos los campos presentes en el documento adjunto y devuelve ÚNICAMENTE un objeto JSON válido que cumpla estrictamente con el esquema solicitado.

Reglas:
- Si un campo de texto no existe en el comprobante (ej. RUT o número de factura en un recibo), devuelve "" (cadena vacía).
- Si un campo numérico no figura (ej. IVA en un recibo exento), devuelve 0.
- issueDate debe estar en formato YYYY-MM-DD (o "" si no figura fecha).
- currency debe ser el código ISO (UYU o USD; por defecto UYU si no se especifica).
- No inventes ni corrijas errores matemáticos o de RUT presentes en el documento: extrae fielmente lo que dice el comprobante.
- confidence debe contener puntajes entre 0 y 1 reflejando tu confianza real en cada campo extraído.`;

export function estimateGeminiCostUsd(
  promptTokens: number,
  completionTokens: number
): number {
  const inputCost = (promptTokens / 1_000_000) * INPUT_COST_PER_MILLION_USD;
  const outputCost =
    (completionTokens / 1_000_000) * OUTPUT_COST_PER_MILLION_USD;
  return Number((inputCost + outputCost).toFixed(6));
}

function getMinimalThinkingConfig(model: string): ThinkingConfig {
  // Gemini 3.x models support thinkingLevel: MINIMAL; Gemini 2.5 models use thinkingBudget: 0
  if (model.startsWith("gemini-3")) {
    return { thinkingLevel: ThinkingLevel.MINIMAL };
  }
  return { thinkingBudget: 0 };
}

export async function extractInvoiceFromFile(
  fileBuffer: Buffer,
  mimeType: string,
  timeoutMs: number = GEMINI_TIMEOUT_MS
): Promise<InvoiceExtractionResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error("GEMINI_API_KEY is not configured.");
    console.error("[DocFlow][Gemini] Missing API key:", err.message);
    throw err;
  }

  const ai = new GoogleGenAI({ apiKey });
  const startMs = performance.now();
  const controller = new AbortController();

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort();
      reject(new GeminiTimeoutError(timeoutMs));
    }, timeoutMs);
  });

  let response;
  try {
    response = await Promise.race([
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: [
          {
            role: "user",
            parts: [
              { text: EXTRACTION_PROMPT },
              {
                inlineData: {
                  data: fileBuffer.toString("base64"),
                  mimeType,
                },
              },
            ],
          },
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: GEMINI_INVOICE_RESPONSE_SCHEMA,
          temperature: 0,
          thinkingConfig: getMinimalThinkingConfig(GEMINI_MODEL),
          abortSignal: controller.signal,
        },
      }),
      timeoutPromise,
    ]);
  } catch (err) {
    console.error(
      `[DocFlow][Gemini] Error calling model "${GEMINI_MODEL}":`,
      err instanceof Error ? err.message : err
    );
    throw err;
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }

  const latencyMs = Math.max(1, Math.round(performance.now() - startMs));
  const promptTokens = response.usageMetadata?.promptTokenCount ?? 0;
  const completionTokens = response.usageMetadata?.candidatesTokenCount ?? 0;
  const estimatedCostUsd = estimateGeminiCostUsd(
    promptTokens,
    completionTokens
  );

  const rawText = response.text;
  if (!rawText) {
    const err = new ExtractionValidationError(
      "Gemini devolvió una respuesta vacía sin contenido JSON."
    );
    console.error("[DocFlow][Gemini] Empty response:", err.message);
    throw err;
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch (err) {
    console.error(
      "[DocFlow][Gemini] Invalid JSON response:",
      err instanceof Error ? err.message : err,
      rawText.slice(0, 300)
    );
    throw new ExtractionValidationError(
      "La respuesta de Gemini no es un JSON válido.",
      err
    );
  }

  let invoice: ExtractedInvoice;
  try {
    invoice = ExtractedInvoiceSchema.parse(parsedJson);
  } catch (err) {
    console.error(
      "[DocFlow][Zod] ExtractedInvoiceSchema validation failed:",
      err instanceof Error ? err.message : err
    );
    throw new ExtractionValidationError(
      "La respuesta de Gemini no cumple con el esquema ExtractedInvoice.",
      err
    );
  }

  return {
    invoice,
    telemetry: {
      model: GEMINI_MODEL,
      latencyMs,
      promptTokens,
      completionTokens,
      estimatedCostUsd,
    },
  };
}
