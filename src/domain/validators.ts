import type {
  ConfidenceScores,
  ExtractedLineItem,
  ValidationIssue,
} from "./schemas";

export interface ValidatableInvoice {
  vendorName: string;
  rut: string;
  invoiceNumber: string;
  issueDate: string;
  currency: string;
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  lineItems?: ExtractedLineItem[];
  confidence?: ConfidenceScores;
}

const VALID_UY_TAX_RATES = new Set([0, 10, 22]);
const MONEY_TOLERANCE = 0.02;
const LOW_CONFIDENCE_THRESHOLD = 0.75;

/**
 * Validates a 12-digit Uruguayan DGI RUT including modulo-11 check digit.
 */
export function isValidUruguayanRut(rawRut: string): boolean {
  const digits = rawRut.replace(/\D/g, "");
  if (digits.length !== 12) return false;

  const prefix = Number(digits.slice(0, 2));
  if (prefix < 1 || prefix > 21) return false;

  if (digits.slice(2, 8) === "000000") return false;
  if (digits.slice(8, 10) !== "00") return false;

  const weights = [4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    sum += Number(digits[i]) * weights[i];
  }

  const remainder = sum % 11;
  let expectedCheckDigit = 11 - remainder;
  if (expectedCheckDigit === 11) expectedCheckDigit = 0;
  if (expectedCheckDigit === 10) return false;

  return Number(digits[11]) === expectedCheckDigit;
}

export function validateInvoice(invoice: ValidatableInvoice): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  // 0. Required identifying fields (vendorName & invoiceNumber)
  if (!invoice.vendorName.trim()) {
    issues.push({
      code: "MISSING_VENDOR_NAME",
      field: "vendorName",
      severity: "error",
      message: "No se detectó el nombre del proveedor/emisor en el comprobante.",
    });
  }

  if (!invoice.invoiceNumber.trim()) {
    issues.push({
      code: "MISSING_INVOICE_NUMBER",
      field: "invoiceNumber",
      severity: "error",
      message:
        "No se detectó un número de factura/comprobante (puede ser un recibo o documento incompleto).",
    });
  }

  // 1. Uruguayan RUT validation
  const cleanRut = invoice.rut.replace(/\D/g, "");
  if (cleanRut.length === 0) {
    issues.push({
      code: "MISSING_RUT",
      field: "rut",
      severity: "error",
      message:
        "No se encontró el RUT del emisor. Completalo manualmente si corresponde a una factura DGI.",
      expected: "12 dígitos",
      actual: "vacío",
    });
  } else if (cleanRut.length !== 12) {
    issues.push({
      code: "INVALID_RUT_FORMAT",
      field: "rut",
      severity: "error",
      message:
        "El RUT uruguayo debe tener exactamente 12 dígitos numéricos válidos según DGI.",
      expected: "12 dígitos",
      actual: `${invoice.rut} (${cleanRut.length} dígitos)`,
    });
  } else if (!isValidUruguayanRut(cleanRut)) {
    issues.push({
      code: "INVALID_RUT_CHECKSUM",
      field: "rut",
      severity: "error",
      message: "El dígito verificador del RUT uruguayo no es válido según DGI.",
      actual: invoice.rut,
    });
  }

  // 2. Valid Uruguayan IVA rate
  const roundedRate = Math.round(invoice.taxRate * 100) / 100;
  if (!VALID_UY_TAX_RATES.has(roundedRate)) {
    issues.push({
      code: "UNUSUAL_TAX_RATE",
      field: "taxRate",
      severity: "warning",
      message: `La tasa de IVA (${invoice.taxRate}%) no corresponde a las alícuotas estándar de Uruguay (0%, 10%, 22%).`,
      expected: "0, 10 o 22",
      actual: invoice.taxRate,
    });
  }

  // 3. IVA amount calculation check
  const expectedTax =
    Math.round(invoice.subtotal * (invoice.taxRate / 100) * 100) / 100;
  if (Math.abs(invoice.taxAmount - expectedTax) > MONEY_TOLERANCE) {
    issues.push({
      code: "TAX_CALCULATION_MISMATCH",
      field: "taxAmount",
      severity: "error",
      message: `El IVA calculado (${invoice.taxRate}% sobre ${invoice.currency} ${invoice.subtotal.toFixed(2)}) debería ser ${expectedTax.toFixed(2)}, pero figura ${invoice.taxAmount.toFixed(2)}.`,
      expected: expectedTax,
      actual: invoice.taxAmount,
    });
  }

  // 4. Total = subtotal + taxAmount check
  const expectedTotal =
    Math.round((invoice.subtotal + invoice.taxAmount) * 100) / 100;
  if (Math.abs(invoice.total - expectedTotal) > MONEY_TOLERANCE) {
    issues.push({
      code: "TOTAL_MISMATCH",
      field: "total",
      severity: "error",
      message: `El total (${invoice.total.toFixed(2)}) no coincide con subtotal + IVA (${expectedTotal.toFixed(2)}).`,
      expected: expectedTotal,
      actual: invoice.total,
    });
  }

  // 5. Line items sum vs subtotal
  if (invoice.lineItems && invoice.lineItems.length > 0) {
    const itemsSum =
      Math.round(
        invoice.lineItems.reduce((acc, item) => acc + item.total, 0) * 100
      ) / 100;
    if (Math.abs(itemsSum - invoice.subtotal) > MONEY_TOLERANCE) {
      issues.push({
        code: "LINE_ITEMS_SUBTOTAL_MISMATCH",
        field: "subtotal",
        severity: "warning",
        message: `La suma de los ítems (${itemsSum.toFixed(2)}) difiere del subtotal (${invoice.subtotal.toFixed(2)}).`,
        expected: invoice.subtotal,
        actual: itemsSum,
      });
    }
  }

  // 6. Issue date validity
  const isIsoDateFormat = /^\d{4}-\d{2}-\d{2}$/.test(invoice.issueDate);
  const parsedDate = isIsoDateFormat
    ? new Date(`${invoice.issueDate}T00:00:00Z`)
    : new Date(Number.NaN);
  if (!isIsoDateFormat || Number.isNaN(parsedDate.getTime())) {
    issues.push({
      code: "INVALID_ISSUE_DATE",
      field: "issueDate",
      severity: "error",
      message:
        "No se detectó una fecha de emisión válida (YYYY-MM-DD). Revisá y corregí la fecha.",
      actual: invoice.issueDate || "vacía",
    });
  }

  // 7. Low confidence warnings
  if (invoice.confidence) {
    for (const [field, score] of Object.entries(invoice.confidence)) {
      if (
        typeof score === "number" &&
        field !== "overall" &&
        score < LOW_CONFIDENCE_THRESHOLD
      ) {
        issues.push({
          code: "LOW_CONFIDENCE_FIELD",
          field,
          severity: "warning",
          message: `Baja confianza de extracción en "${field}" (${Math.round(score * 100)}%). Requiere revisión manual.`,
          expected: `>= ${Math.round(LOW_CONFIDENCE_THRESHOLD * 100)}%`,
          actual: `${Math.round(score * 100)}%`,
        });
      }
    }
  }

  return issues;
}

export function hasBlockingValidationErrors(issues: ValidationIssue[]): boolean {
  return issues.some((issue) => issue.severity === "error");
}
