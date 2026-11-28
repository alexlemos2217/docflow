import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import {
  aiTelemetry,
  bankTransactions,
  db,
  documents,
  lineItems,
  reconciliations,
  type DocumentStatus,
} from "@/db";
import { findReconciliationCandidates } from "@/domain/reconciler";
import {
  hasBlockingValidationErrors,
  validateInvoice,
} from "@/domain/validators";
import {
  ExtractionValidationError,
  GeminiTimeoutError,
  extractInvoiceFromFile,
} from "@/lib/ai/gemini";

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

function toNumericString(value: number, decimals = 2): string {
  return value.toFixed(decimals);
}

function toSafeIsoDate(rawDate: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    const parsed = new Date(`${rawDate}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime())) {
      return rawDate;
    }
  }
  return new Date().toISOString().slice(0, 10);
}

export async function POST(request: NextRequest) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Se esperaba un cuerpo multipart/form-data con el campo 'file'." },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Falta el archivo en el campo 'file'." },
      { status: 400 }
    );
  }

  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return NextResponse.json(
      {
        error: `Tipo de archivo no soportado: ${file.type || "desconocido"}. Permitidos: PDF, JPG, PNG, WEBP.`,
      },
      { status: 400 }
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const fileBuffer = Buffer.from(arrayBuffer);

  if (fileBuffer.length === 0) {
    return NextResponse.json(
      { error: "El archivo está vacío." },
      { status: 400 }
    );
  }

  // 1. Compute SHA-256 hash and check duplicates
  const fileHash = createHash("sha256").update(fileBuffer).digest("hex");

  const existingDocument = await db.query.documents.findFirst({
    where: eq(documents.fileHash, fileHash),
    with: {
      lineItems: true,
      reconciliations: {
        with: { bankTransaction: true },
      },
      aiTelemetry: true,
    },
  });

  if (existingDocument) {
    return NextResponse.json(
      {
        error: "Este documento ya fue procesado anteriormente (duplicado por SHA-256).",
        document: existingDocument,
      },
      { status: 409 }
    );
  }

  // 2. Extract structured invoice with Gemini
  let extractionResult;
  try {
    extractionResult = await extractInvoiceFromFile(fileBuffer, file.type);
  } catch (err) {
    if (err instanceof GeminiTimeoutError) {
      console.error("[DocFlow][Extract] Timeout:", err.message);
      return NextResponse.json(
        {
          error: err.message,
          code: "EXTRACTION_TIMEOUT",
        },
        { status: 504 }
      );
    }

    if (err instanceof ExtractionValidationError) {
      console.error("[DocFlow][Extract] Schema validation error:", err.message);
      return NextResponse.json(
        {
          error: err.message,
          code: "EXTRACTION_SCHEMA_INVALID",
        },
        { status: 422 }
      );
    }

    const message =
      err instanceof Error
        ? err.message
        : "Error inesperado al procesar el documento con Gemini.";
    console.error("[DocFlow][Extract] Gemini error:", message);
    return NextResponse.json(
      { error: message, code: "EXTRACTION_FAILED" },
      { status: 502 }
    );
  }

  const { invoice, telemetry } = extractionResult;

  // 3. Run deterministic validations
  const validationIssues = validateInvoice(invoice);

  // 4. Run reconciliation engine against bank transactions in DB
  const availableTransactions = await db.select().from(bankTransactions);
  const candidates = findReconciliationCandidates(
    {
      vendorName: invoice.vendorName,
      invoiceNumber: invoice.invoiceNumber,
      issueDate: invoice.issueDate,
      currency: invoice.currency,
      total: invoice.total,
    },
    availableTransactions
  );

  if (candidates.length > 1) {
    validationIssues.push({
      code: "MULTIPLE_BANK_CANDIDATES",
      field: "total",
      severity: "warning",
      message: `Se encontraron ${candidates.length} movimientos bancarios candidatos. Requiere selección manual.`,
    });
  }

  const initialStatus: DocumentStatus = hasBlockingValidationErrors(
    validationIssues
  )
    ? "needs_review"
    : "pending";

  // 5. Persist everything atomically in a Drizzle transaction
  const safeIssueDate = toSafeIsoDate(invoice.issueDate);

  const createdDocumentId = await db.transaction(async (tx) => {
    const [insertedDoc] = await tx
      .insert(documents)
      .values({
        fileHash,
        fileName: file.name || "documento",
        vendorName: invoice.vendorName || "Proveedor sin identificar",
        rut: invoice.rut,
        invoiceNumber: invoice.invoiceNumber,
        issueDate: safeIssueDate,
        currency: invoice.currency.toUpperCase(),
        subtotal: toNumericString(invoice.subtotal, 2),
        taxRate: toNumericString(invoice.taxRate, 2),
        taxAmount: toNumericString(invoice.taxAmount, 2),
        total: toNumericString(invoice.total, 2),
        status: initialStatus,
        confidenceJson: invoice.confidence,
        validationIssuesJson: validationIssues,
      })
      .returning({ id: documents.id });

    if (invoice.lineItems.length > 0) {
      await tx.insert(lineItems).values(
        invoice.lineItems.map((item) => ({
          documentId: insertedDoc.id,
          description: item.description,
          quantity: toNumericString(item.quantity, 3),
          unitPrice: toNumericString(item.unitPrice, 2),
          total: toNumericString(item.total, 2),
        }))
      );
    }

    if (candidates.length > 0) {
      await tx.insert(reconciliations).values(
        candidates.map((candidate) => ({
          documentId: insertedDoc.id,
          bankTransactionId: candidate.bankTransactionId,
          matchScore: candidate.matchScore,
          status: "suggested" as const,
          reviewedByHuman: false,
        }))
      );
    }

    await tx.insert(aiTelemetry).values({
      documentId: insertedDoc.id,
      model: telemetry.model,
      latencyMs: telemetry.latencyMs,
      promptTokens: telemetry.promptTokens,
      completionTokens: telemetry.completionTokens,
      estimatedCostUsd: toNumericString(telemetry.estimatedCostUsd, 6),
      humanCorrectionsCount: 0,
    });

    return insertedDoc.id;
  });

  const fullDocument = await db.query.documents.findFirst({
    where: eq(documents.id, createdDocumentId),
    with: {
      lineItems: true,
      reconciliations: {
        with: { bankTransaction: true },
      },
      aiTelemetry: true,
    },
  });

  return NextResponse.json(
    {
      document: fullDocument,
      validationIssues,
      reconciliationCandidates: fullDocument?.reconciliations ?? [],
    },
    { status: 201 }
  );
}
