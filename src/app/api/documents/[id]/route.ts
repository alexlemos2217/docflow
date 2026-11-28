import { and, desc, eq, ne, sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import {
  aiTelemetry,
  bankTransactions,
  db,
  documents,
  reconciliations,
  type DocumentStatus,
} from "@/db";
import { DocumentPatchSchema } from "@/domain/schemas";
import {
  hasBlockingValidationErrors,
  validateInvoice,
} from "@/domain/validators";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json(
      { error: "ID de documento inválido." },
      { status: 400 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Cuerpo JSON inválido." },
      { status: 400 }
    );
  }

  const parsed = DocumentPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Datos de actualización inválidos.",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const patch = parsed.data;

  const existing = await db.query.documents.findFirst({
    where: eq(documents.id, id),
    with: {
      lineItems: true,
      aiTelemetry: {
        orderBy: [desc(aiTelemetry.createdAt)],
      },
    },
  });

  if (!existing) {
    return NextResponse.json(
      { error: "Documento no encontrado." },
      { status: 404 }
    );
  }

  // Count how many extracted fields were modified by the human reviewer
  let modifiedFieldsCount = 0;

  if (patch.vendorName !== undefined && patch.vendorName !== existing.vendorName) {
    modifiedFieldsCount++;
  }
  if (patch.rut !== undefined && patch.rut !== existing.rut) {
    modifiedFieldsCount++;
  }
  if (
    patch.invoiceNumber !== undefined &&
    patch.invoiceNumber !== existing.invoiceNumber
  ) {
    modifiedFieldsCount++;
  }
  if (patch.issueDate !== undefined && patch.issueDate !== existing.issueDate) {
    modifiedFieldsCount++;
  }
  if (
    patch.currency !== undefined &&
    patch.currency.toUpperCase() !== existing.currency.toUpperCase()
  ) {
    modifiedFieldsCount++;
  }
  if (
    patch.subtotal !== undefined &&
    Math.abs(patch.subtotal - Number(existing.subtotal)) > 0.001
  ) {
    modifiedFieldsCount++;
  }
  if (
    patch.taxRate !== undefined &&
    Math.abs(patch.taxRate - Number(existing.taxRate)) > 0.001
  ) {
    modifiedFieldsCount++;
  }
  if (
    patch.taxAmount !== undefined &&
    Math.abs(patch.taxAmount - Number(existing.taxAmount)) > 0.001
  ) {
    modifiedFieldsCount++;
  }
  if (
    patch.total !== undefined &&
    Math.abs(patch.total - Number(existing.total)) > 0.001
  ) {
    modifiedFieldsCount++;
  }

  const merged = {
    vendorName: patch.vendorName ?? existing.vendorName,
    rut: patch.rut ?? existing.rut,
    invoiceNumber: patch.invoiceNumber ?? existing.invoiceNumber,
    issueDate: patch.issueDate ?? existing.issueDate,
    currency: (patch.currency ?? existing.currency).toUpperCase(),
    subtotal: patch.subtotal ?? Number(existing.subtotal),
    taxRate: patch.taxRate ?? Number(existing.taxRate),
    taxAmount: patch.taxAmount ?? Number(existing.taxAmount),
    total: patch.total ?? Number(existing.total),
  };

  // Re-run deterministic validations on the updated values
  const validationIssues = validateInvoice({
    ...merged,
    lineItems: existing.lineItems.map((item) => ({
      description: item.description,
      quantity: Number(item.quantity),
      unitPrice: Number(item.unitPrice),
      total: Number(item.total),
    })),
    confidence: existing.confidenceJson,
  });

  const shouldReconcile =
    Boolean(patch.bankTransactionId) && patch.approveReconciliation !== false;

  if (shouldReconcile && patch.bankTransactionId) {
    const targetTx = await db.query.bankTransactions.findFirst({
      where: eq(bankTransactions.id, patch.bankTransactionId),
    });
    if (!targetTx) {
      return NextResponse.json(
        { error: "El movimiento bancario indicado no existe." },
        { status: 404 }
      );
    }
  }

  let nextStatus: DocumentStatus;
  if (shouldReconcile) {
    nextStatus = "reconciled";
  } else if (patch.status) {
    nextStatus = patch.status;
  } else if (hasBlockingValidationErrors(validationIssues)) {
    nextStatus = "needs_review";
  } else {
    nextStatus = existing.status === "reconciled" ? "reconciled" : "pending";
  }

  await db.transaction(async (tx) => {
    await tx
      .update(documents)
      .set({
        vendorName: merged.vendorName,
        rut: merged.rut,
        invoiceNumber: merged.invoiceNumber,
        issueDate: merged.issueDate,
        currency: merged.currency,
        subtotal: merged.subtotal.toFixed(2),
        taxRate: merged.taxRate.toFixed(2),
        taxAmount: merged.taxAmount.toFixed(2),
        total: merged.total.toFixed(2),
        status: nextStatus,
        validationIssuesJson: validationIssues,
      })
      .where(eq(documents.id, id));

    if (modifiedFieldsCount > 0 && existing.aiTelemetry.length > 0) {
      const latestTelemetryId = existing.aiTelemetry[0].id;
      await tx
        .update(aiTelemetry)
        .set({
          humanCorrectionsCount: sql`${aiTelemetry.humanCorrectionsCount} + ${modifiedFieldsCount}`,
        })
        .where(eq(aiTelemetry.id, latestTelemetryId));
    }

    if (shouldReconcile && patch.bankTransactionId) {
      const existingMatch = await tx.query.reconciliations.findFirst({
        where: and(
          eq(reconciliations.documentId, id),
          eq(reconciliations.bankTransactionId, patch.bankTransactionId)
        ),
      });

      if (existingMatch) {
        await tx
          .update(reconciliations)
          .set({
            status: "confirmed",
            reviewedByHuman: true,
          })
          .where(eq(reconciliations.id, existingMatch.id));
      } else {
        await tx.insert(reconciliations).values({
          documentId: id,
          bankTransactionId: patch.bankTransactionId,
          matchScore: 1,
          status: "confirmed",
          reviewedByHuman: true,
        });
      }

      // Mark any other candidate reconciliations for this document as rejected
      await tx
        .update(reconciliations)
        .set({
          status: "rejected",
          reviewedByHuman: true,
        })
        .where(
          and(
            eq(reconciliations.documentId, id),
            ne(reconciliations.bankTransactionId, patch.bankTransactionId)
          )
        );
    }
  });

  const updatedDocument = await db.query.documents.findFirst({
    where: eq(documents.id, id),
    with: {
      lineItems: true,
      reconciliations: {
        with: {
          bankTransaction: true,
        },
      },
      aiTelemetry: true,
    },
  });

  return NextResponse.json({
    document: updatedDocument,
    modifiedFieldsCount,
    validationIssues,
  });
}
