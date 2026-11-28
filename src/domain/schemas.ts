import { z } from "zod";

export const CurrencySchema = z
  .enum(["UYU", "USD"])
  .or(z.string().min(3).max(5));

export const DocumentStatusSchema = z.enum([
  "pending",
  "needs_review",
  "reconciled",
  "rejected",
]);

const optionalStringWithDefault = z
  .union([z.string(), z.null(), z.undefined()])
  .optional()
  .transform((val) => (typeof val === "string" ? val.trim() : ""));

const nonNegativeNumberWithDefault = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .optional()
  .transform((val, ctx) => {
    if (val === null || val === undefined || val === "") return 0;
    const num = typeof val === "number" ? val : Number(val);
    if (!Number.isFinite(num) || num < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Expected a non-negative number",
      });
      return z.NEVER;
    }
    return num;
  });

export const ExtractedLineItemSchema = z.object({
  description: optionalStringWithDefault.transform((s) => s || "Ítem sin descripción"),
  quantity: nonNegativeNumberWithDefault,
  unitPrice: nonNegativeNumberWithDefault,
  total: nonNegativeNumberWithDefault,
});

export const ConfidenceScoresSchema = z
  .object({
    overall: z.number().min(0).max(1).optional(),
    vendorName: z.number().min(0).max(1).optional(),
    rut: z.number().min(0).max(1).optional(),
    invoiceNumber: z.number().min(0).max(1).optional(),
    issueDate: z.number().min(0).max(1).optional(),
    subtotal: z.number().min(0).max(1).optional(),
    taxRate: z.number().min(0).max(1).optional(),
    taxAmount: z.number().min(0).max(1).optional(),
    total: z.number().min(0).max(1).optional(),
  })
  .catchall(z.number().min(0).max(1).optional());

export const ExtractedInvoiceSchema = z
  .object({
    vendorName: optionalStringWithDefault,
    rut: optionalStringWithDefault,
    invoiceNumber: optionalStringWithDefault,
    issueDate: optionalStringWithDefault,
    currency: optionalStringWithDefault.transform((val) =>
      val.length >= 3 && val.length <= 5 ? val.toUpperCase() : "UYU"
    ),
    subtotal: nonNegativeNumberWithDefault,
    taxRate: nonNegativeNumberWithDefault.refine((val) => val <= 100, {
      message: "taxRate must be <= 100",
    }),
    taxAmount: nonNegativeNumberWithDefault,
    total: nonNegativeNumberWithDefault,
    lineItems: z
      .union([z.array(ExtractedLineItemSchema), z.null(), z.undefined()])
      .optional()
      .transform((val) => val ?? []),
    confidence: z
      .union([ConfidenceScoresSchema, z.null(), z.undefined()])
      .optional()
      .transform((val) => val ?? {}),
  })
  .refine(
    (data) =>
      data.vendorName.length > 0 ||
      data.rut.length > 0 ||
      data.invoiceNumber.length > 0 ||
      data.total > 0 ||
      data.subtotal > 0 ||
      data.lineItems.length > 0,
    {
      message:
        "El documento extraído no contiene ningún dato reconocible de factura o recibo.",
    }
  );

export const ValidationIssueSchema = z.object({
  code: z.string(),
  field: z.string(),
  severity: z.enum(["error", "warning"]),
  message: z.string(),
  expected: z.union([z.string(), z.number()]).optional(),
  actual: z.union([z.string(), z.number()]).optional(),
});

export const DocumentPatchSchema = z.object({
  vendorName: z.string().optional(),
  rut: z.string().optional(),
  invoiceNumber: z.string().optional(),
  issueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "issueDate must be YYYY-MM-DD")
    .optional(),
  currency: z.string().min(3).max(5).optional(),
  subtotal: z.number().nonnegative().optional(),
  taxRate: z.number().min(0).max(100).optional(),
  taxAmount: z.number().nonnegative().optional(),
  total: z.number().nonnegative().optional(),
  status: DocumentStatusSchema.optional(),
  bankTransactionId: z.string().uuid().optional(),
  approveReconciliation: z.boolean().optional(),
});

export type ExtractedLineItem = z.infer<typeof ExtractedLineItemSchema>;
export type ExtractedInvoice = z.infer<typeof ExtractedInvoiceSchema>;
export type ConfidenceScores = z.infer<typeof ConfidenceScoresSchema>;
export type ValidationIssue = z.infer<typeof ValidationIssueSchema>;
export type DocumentPatchInput = z.infer<typeof DocumentPatchSchema>;
