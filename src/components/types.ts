import type {
  ConfidenceScores,
  DocumentStatus,
  ReconciliationStatus,
  ValidationIssue,
} from "@/db/schema";

export interface LineItemRecord {
  id: string;
  documentId: string;
  description: string;
  quantity: string;
  unitPrice: string;
  total: string;
}

export interface BankTransactionRecord {
  id: string;
  date: string;
  description: string;
  amount: string;
  currency: string;
  externalRef: string;
  createdAt: string;
}

export interface ReconciliationRecord {
  id: string;
  documentId: string;
  bankTransactionId: string;
  matchScore: number;
  status: ReconciliationStatus;
  reviewedByHuman: boolean;
  createdAt: string;
  bankTransaction?: BankTransactionRecord;
}

export interface AiTelemetryRecord {
  id: string;
  documentId: string;
  model: string;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: string;
  humanCorrectionsCount: number;
  createdAt: string;
}

export interface DocumentRecord {
  id: string;
  fileHash: string;
  fileName: string;
  vendorName: string;
  rut: string;
  invoiceNumber: string;
  issueDate: string;
  currency: string;
  subtotal: string;
  taxRate: string;
  taxAmount: string;
  total: string;
  status: DocumentStatus;
  confidenceJson: ConfidenceScores;
  validationIssuesJson: ValidationIssue[];
  createdAt: string;
  updatedAt: string;
  lineItems: LineItemRecord[];
  reconciliations: ReconciliationRecord[];
  aiTelemetry: AiTelemetryRecord[];
}

export interface TelemetrySummary {
  totalDocuments: number;
  totalRuns: number;
  avgLatencyMs: number;
  totalEstimatedCostUsd: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalHumanCorrections: number;
  runsWithHumanCorrections: number;
  humanCorrectionRate: number;
}

export interface LocalFilePreview {
  url: string;
  mimeType: string;
  fileName: string;
}

export type ActiveTab = "review" | "observability";
export type DocumentFilter = "all" | "needs_review" | "pending" | "reconciled";

export function formatMoney(
  value: string | number,
  currency: string = "UYU"
): string {
  const num = typeof value === "string" ? Number.parseFloat(value) : value;
  if (Number.isNaN(num)) return `${currency} 0,00`;
  const formatted = new Intl.NumberFormat("es-UY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
  return `${currency.toUpperCase()} ${formatted}`;
}

export function formatUsd(value: string | number): string {
  const num = typeof value === "string" ? Number.parseFloat(value) : value;
  if (Number.isNaN(num)) return "$0.0000";
  return `$${num.toFixed(4)}`;
}

export function getStatusMeta(status: DocumentStatus): {
  label: string;
  badgeClass: string;
  dotClass: string;
} {
  switch (status) {
    case "reconciled":
      return {
        label: "Conciliado",
        badgeClass:
          "bg-emerald-50 text-emerald-700 border border-emerald-200/80",
        dotClass: "bg-emerald-600",
      };
    case "needs_review":
      return {
        label: "Revisión",
        badgeClass: "bg-amber-50 text-amber-800 border border-amber-200/80",
        dotClass: "bg-amber-500",
      };
    case "rejected":
      return {
        label: "Rechazado",
        badgeClass: "bg-red-50 text-red-700 border border-red-200/80",
        dotClass: "bg-red-600",
      };
    case "pending":
    default:
      return {
        label: "Pendiente",
        badgeClass: "bg-zinc-100 text-zinc-700 border border-zinc-200",
        dotClass: "bg-zinc-400",
      };
  }
}
