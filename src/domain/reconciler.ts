export interface ReconcilableInvoice {
  vendorName: string;
  invoiceNumber: string;
  issueDate: string;
  currency: string;
  total: number;
}

export interface ReconcilableBankTransaction {
  id: string;
  date: string;
  description: string;
  amount: number | string;
  currency: string;
  externalRef: string;
}

export interface ReconciliationCandidate {
  bankTransactionId: string;
  matchScore: number;
  reasons: string[];
}

const MIN_CANDIDATE_SCORE = 0.5;
const STOP_WORDS = new Set([
  "de",
  "la",
  "el",
  "los",
  "las",
  "del",
  "y",
  "sa",
  "srl",
  "sas",
  "ltda",
  "transf",
  "transferencia",
  "debito",
  "pago",
  "fact",
  "factura",
]);

function normalizeTokens(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}

function daysBetween(dateA: string, dateB: string): number {
  const a = new Date(`${dateA}T00:00:00Z`).getTime();
  const b = new Date(`${dateB}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return Number.POSITIVE_INFINITY;
  return (b - a) / (1000 * 60 * 60 * 24);
}

/**
 * Deterministic reconciliation engine that scores candidate bank transactions
 * for an extracted invoice based on currency, amount, date proximity, and text overlap.
 */
export function findReconciliationCandidates(
  invoice: ReconcilableInvoice,
  transactions: ReconcilableBankTransaction[]
): ReconciliationCandidate[] {
  const invoiceVendorTokens = normalizeTokens(invoice.vendorName);
  const normalizedInvoiceNumber = invoice.invoiceNumber
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

  const candidates: ReconciliationCandidate[] = [];

  for (const tx of transactions) {
    if (tx.currency.toUpperCase() !== invoice.currency.toUpperCase()) {
      continue;
    }

    const txAmount =
      typeof tx.amount === "string" ? Number.parseFloat(tx.amount) : tx.amount;
    if (Number.isNaN(txAmount)) continue;

    let score = 0;
    const reasons: string[] = [];

    // 1. Amount match (up to 0.55)
    const amountDiff = Math.abs(txAmount - invoice.total);
    const relativeDiff = invoice.total > 0 ? amountDiff / invoice.total : 1;

    if (amountDiff <= 0.02) {
      score += 0.55;
      reasons.push("exact_amount");
    } else if (relativeDiff <= 0.01) {
      score += 0.4;
      reasons.push("near_amount");
    } else if (relativeDiff <= 0.03) {
      score += 0.2;
      reasons.push("close_amount");
    } else {
      // If amount differs by more than 3%, skip as a candidate
      continue;
    }

    // 2. Date proximity (up to 0.20)
    const diffDays = daysBetween(invoice.issueDate, tx.date);
    if (diffDays >= -2 && diffDays <= 7) {
      score += 0.2;
      reasons.push("date_within_7d");
    } else if (diffDays >= -5 && diffDays <= 30) {
      score += 0.14;
      reasons.push("date_within_30d");
    } else if (diffDays >= -10 && diffDays <= 60) {
      score += 0.07;
      reasons.push("date_within_60d");
    }

    // 3. Description / invoice number / vendor name overlap (up to 0.25)
    const normalizedDesc = tx.description
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    if (
      normalizedInvoiceNumber.length >= 4 &&
      normalizedDesc.includes(normalizedInvoiceNumber)
    ) {
      score += 0.15;
      reasons.push("invoice_number_match");
    }

    const txTokens = new Set(normalizeTokens(tx.description));
    const matchedVendorTokens = invoiceVendorTokens.filter((token) =>
      txTokens.has(token)
    );
    if (matchedVendorTokens.length > 0 && invoiceVendorTokens.length > 0) {
      const overlapRatio = Math.min(
        1,
        matchedVendorTokens.length / Math.min(invoiceVendorTokens.length, 3)
      );
      score += Math.round(overlapRatio * 0.15 * 100) / 100;
      reasons.push("vendor_name_overlap");
    }

    const clampedScore = Math.min(0.99, Math.round(score * 100) / 100);
    if (clampedScore >= MIN_CANDIDATE_SCORE) {
      candidates.push({
        bankTransactionId: tx.id,
        matchScore: clampedScore,
        reasons,
      });
    }
  }

  return candidates.sort((a, b) => b.matchScore - a.matchScore);
}
