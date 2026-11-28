"use client";

import { Check, ChevronDown, ChevronRight, Copy, Loader2 } from "lucide-react";
import { useState } from "react";
import type { ValidationIssue } from "@/db/schema";
import type { BankTransactionRecord, DocumentRecord } from "./types";
import { formatMoney } from "./types";

interface HumanReviewPanelProps {
  document: DocumentRecord | null;
  bankTransactions: BankTransactionRecord[];
  onSaved: (updatedDoc: DocumentRecord, modifiedFieldsCount: number) => void;
}

type PanelTab = "form" | "json";

export function HumanReviewPanel({
  document,
  bankTransactions,
  onSaved,
}: HumanReviewPanelProps) {
  const [tab, setTab] = useState<PanelTab>("form");
  const [summaryExpanded, setSummaryExpanded] = useState(false);

  const [vendorName, setVendorName] = useState(document?.vendorName ?? "");
  const [rut, setRut] = useState(document?.rut ?? "");
  const [invoiceNumber, setInvoiceNumber] = useState(
    document?.invoiceNumber ?? ""
  );
  const [issueDate, setIssueDate] = useState(document?.issueDate ?? "");
  const [currency, setCurrency] = useState(document?.currency ?? "UYU");
  const [subtotal, setSubtotal] = useState(document?.subtotal ?? "0.00");
  const [taxRate, setTaxRate] = useState(document?.taxRate ?? "22.00");
  const [taxAmount, setTaxAmount] = useState(document?.taxAmount ?? "0.00");
  const [total, setTotal] = useState(document?.total ?? "0.00");

  const defaultSelectedTx =
    document?.reconciliations.find((r) => r.status === "confirmed")
      ?.bankTransactionId ??
    document?.reconciliations.find((r) => r.status === "suggested")
      ?.bankTransactionId ??
    "";

  const [selectedBankTxId, setSelectedBankTxId] =
    useState<string>(defaultSelectedTx);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);

  if (!document) {
    return (
      <section className="flex h-full flex-col items-center justify-center bg-white p-8 text-center">
        <p className="text-xs font-medium text-zinc-700">Revisión y cruce</p>
        <p className="mt-1 text-[11px] text-zinc-500">
          Elegí una factura para revisar campos extraídos y aprobar la
          conciliación bancaria.
        </p>
      </section>
    );
  }

  const confidence = document.confidenceJson ?? {};
  const issues = document.validationIssuesJson ?? [];

  const issuesByField = new Map<string, ValidationIssue[]>();
  for (const issue of issues) {
    const list = issuesByField.get(issue.field) ?? [];
    list.push(issue);
    issuesByField.set(issue.field, list);
  }

  const fiscalErrorsCount = issues.filter(
    (i) => i.severity === "error"
  ).length;
  const lowConfidenceCount = issues.filter(
    (i) => i.code === "LOW_CONFIDENCE_FIELD"
  ).length;
  const otherWarningsCount = issues.filter(
    (i) => i.severity === "warning" && i.code !== "LOW_CONFIDENCE_FIELD"
  ).length;

  const summaryParts: string[] = [];
  if (fiscalErrorsCount > 0) {
    summaryParts.push(
      `${fiscalErrorsCount} ${fiscalErrorsCount === 1 ? "error fiscal" : "errores fiscales"}`
    );
  }
  if (lowConfidenceCount > 0) {
    summaryParts.push(
      `${lowConfidenceCount} ${lowConfidenceCount === 1 ? "campo de baja confianza" : "campos de baja confianza"}`
    );
  }
  if (otherWarningsCount > 0) {
    summaryParts.push(
      `${otherWarningsCount} ${otherWarningsCount === 1 ? "advertencia" : "advertencias"}`
    );
  }

  const candidateIds = new Set(
    document.reconciliations.map((r) => r.bankTransactionId)
  );
  const otherBankTransactions = bankTransactions.filter(
    (tx) =>
      !candidateIds.has(tx.id) &&
      tx.currency.toUpperCase() === currency.toUpperCase()
  );

  const strictJsonPayload = {
    vendorName,
    rut,
    invoiceNumber,
    issueDate,
    currency,
    subtotal: Number.parseFloat(subtotal) || 0,
    taxRate: Number.parseFloat(taxRate) || 0,
    taxAmount: Number.parseFloat(taxAmount) || 0,
    total: Number.parseFloat(total) || 0,
    lineItems: document.lineItems.map((item) => ({
      description: item.description,
      quantity: Number.parseFloat(item.quantity) || 0,
      unitPrice: Number.parseFloat(item.unitPrice) || 0,
      total: Number.parseFloat(item.total) || 0,
    })),
    confidence,
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(strictJsonPayload, null, 2)
      );
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setIsSaving(true);

    try {
      const payload: Record<string, unknown> = {
        vendorName: vendorName.trim(),
        rut: rut.trim(),
        invoiceNumber: invoiceNumber.trim(),
        issueDate: issueDate.trim(),
        currency: currency.trim().toUpperCase(),
        subtotal: Number.parseFloat(subtotal),
        taxRate: Number.parseFloat(taxRate),
        taxAmount: Number.parseFloat(taxAmount),
        total: Number.parseFloat(total),
      };

      if (selectedBankTxId) {
        payload.bankTransactionId = selectedBankTxId;
        payload.approveReconciliation = true;
      }

      const res = await fetch(`/api/documents/${document.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        setSaveError(
          data.error || "No se pudieron guardar los cambios del documento."
        );
        return;
      }

      onSaved(data.document as DocumentRecord, data.modifiedFieldsCount ?? 0);
    } catch {
      setSaveError("Error de red al guardar en /api/documents/[id].");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="flex h-full flex-col overflow-hidden bg-white">
      {/* Panel header tabs */}
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-2">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setTab("form")}
            className={`text-xs font-medium transition-colors ${
              tab === "form"
                ? "text-zinc-950"
                : "text-zinc-400 hover:text-zinc-700"
            }`}
          >
            Formulario
          </button>
          <button
            type="button"
            onClick={() => setTab("json")}
            className={`text-xs font-medium transition-colors ${
              tab === "json"
                ? "text-zinc-950"
                : "text-zinc-400 hover:text-zinc-700"
            }`}
          >
            JSON Estricto (Zod)
          </button>
        </div>

        {typeof confidence.overall === "number" && (
          <span className="font-mono text-[11px] tabular-nums text-zinc-400">
            Conf. {Math.round(confidence.overall * 100)}%
          </span>
        )}
      </div>

      {tab === "json" ? (
        <div className="flex flex-1 flex-col overflow-hidden p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-[11px] text-zinc-500">
              ExtractedInvoiceSchema
            </span>
            <button
              type="button"
              onClick={handleCopyJson}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 transition-colors hover:bg-zinc-50"
            >
              {copiedJson ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600" />
                  Copiado
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  Copiar
                </>
              )}
            </button>
          </div>
          <pre className="flex-1 overflow-auto rounded-md border border-zinc-200 bg-[#FAFAFA] p-3 font-mono text-[11px] leading-relaxed text-zinc-800">
            {JSON.stringify(strictJsonPayload, null, 2)}
          </pre>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="flex flex-1 flex-col overflow-hidden"
        >
          {/* Single compact collapsible validation summary line */}
          <div className="border-b border-zinc-200 bg-[#FAFAFA] px-4 py-2">
            {issues.length === 0 ? (
              <div className="flex items-center gap-2 text-xs text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                <span className="font-medium">Validación fiscal OK</span>
              </div>
            ) : (
              <div>
                <button
                  type="button"
                  onClick={() => setSummaryExpanded((prev) => !prev)}
                  className="flex w-full items-center justify-between gap-2 text-left text-xs"
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        fiscalErrorsCount > 0 ? "bg-red-600" : "bg-amber-500"
                      }`}
                    />
                    <span
                      className={`font-medium ${
                        fiscalErrorsCount > 0
                          ? "text-red-700"
                          : "text-amber-800"
                      }`}
                    >
                      {summaryParts.join(" · ")}
                    </span>
                  </span>
                  {summaryExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  )}
                </button>

                {summaryExpanded && (
                  <ul className="mt-2 space-y-1 border-t border-zinc-200 pt-2">
                    {issues.map((issue, idx) => (
                      <li
                        key={`${issue.code}-${idx}`}
                        className={`text-[11px] leading-snug ${
                          issue.severity === "error"
                            ? "text-red-600"
                            : "text-amber-700"
                        }`}
                      >
                        <span className="font-mono font-medium">
                          {issue.field}:
                        </span>{" "}
                        {issue.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Main scrollable form — front and center */}
          <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
            <div className="space-y-3">
              <FieldInput
                label="Proveedor"
                value={vendorName}
                onChange={setVendorName}
                confidence={confidence.vendorName}
                issues={issuesByField.get("vendorName")}
              />

              <div className="grid grid-cols-2 gap-3">
                <FieldInput
                  label="RUT (DGI)"
                  value={rut}
                  onChange={setRut}
                  confidence={confidence.rut}
                  issues={issuesByField.get("rut")}
                  mono
                />
                <FieldInput
                  label="N° Factura"
                  value={invoiceNumber}
                  onChange={setInvoiceNumber}
                  confidence={confidence.invoiceNumber}
                  issues={issuesByField.get("invoiceNumber")}
                  mono
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <FieldInput
                  label="Fecha emisión"
                  type="date"
                  value={issueDate}
                  onChange={setIssueDate}
                  confidence={confidence.issueDate}
                  issues={issuesByField.get("issueDate")}
                  mono
                />
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-[11px] font-medium text-zinc-600">
                      Moneda
                    </label>
                  </div>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-950 outline-none transition-colors focus:border-zinc-900"
                  >
                    <option value="UYU">UYU</option>
                    <option value="USD">USD</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <FieldInput
                  label="Subtotal"
                  type="number"
                  step="0.01"
                  value={subtotal}
                  onChange={setSubtotal}
                  confidence={confidence.subtotal}
                  issues={issuesByField.get("subtotal")}
                  mono
                />
                <FieldInput
                  label="Tasa IVA (%)"
                  type="number"
                  step="0.01"
                  value={taxRate}
                  onChange={setTaxRate}
                  confidence={confidence.taxRate}
                  issues={issuesByField.get("taxRate")}
                  mono
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <FieldInput
                  label="Monto IVA"
                  type="number"
                  step="0.01"
                  value={taxAmount}
                  onChange={setTaxAmount}
                  confidence={confidence.taxAmount}
                  issues={issuesByField.get("taxAmount")}
                  mono
                />
                <FieldInput
                  label="Total"
                  type="number"
                  step="0.01"
                  value={total}
                  onChange={setTotal}
                  confidence={confidence.total}
                  issues={issuesByField.get("total")}
                  mono
                />
              </div>
            </div>

            {/* Bank reconciliation section */}
            <div className="border-t border-zinc-200 pt-4">
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Conciliación bancaria
                </h3>
                <span className="font-mono text-[11px] text-zinc-400">
                  {document.reconciliations.length} sugeridos
                </span>
              </div>

              <div className="space-y-1.5">
                {document.reconciliations.map((rec) => {
                  const tx = rec.bankTransaction;
                  if (!tx) return null;
                  const checked = selectedBankTxId === tx.id;
                  const scorePct = Math.round(rec.matchScore * 100);

                  return (
                    <label
                      key={rec.id}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2 transition-colors ${
                        checked
                          ? "border-zinc-900 bg-zinc-50"
                          : "border-zinc-200 bg-white hover:border-zinc-300"
                      }`}
                    >
                      <input
                        type="radio"
                        name="bankTransactionId"
                        value={tx.id}
                        checked={checked}
                        onChange={() => setSelectedBankTxId(tx.id)}
                        className="mt-0.5 accent-zinc-900"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-xs font-medium text-zinc-900">
                            {tx.description}
                          </span>
                          <span className="shrink-0 font-mono text-[11px] tabular-nums text-zinc-500">
                            {scorePct}%
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between font-mono text-[11px] tabular-nums text-zinc-500">
                          <span>
                            {tx.date} · {tx.externalRef}
                          </span>
                          <span className="font-medium text-zinc-900">
                            {formatMoney(tx.amount, tx.currency)}
                          </span>
                        </div>
                        {rec.status === "confirmed" && (
                          <p className="mt-1 text-[11px] font-medium text-emerald-700">
                            Conciliación confirmada
                            {rec.reviewedByHuman ? " · Revisado" : ""}
                          </p>
                        )}
                      </div>
                    </label>
                  );
                })}

                {otherBankTransactions.map((tx) => {
                  const checked = selectedBankTxId === tx.id;
                  return (
                    <label
                      key={tx.id}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2 transition-colors ${
                        checked
                          ? "border-zinc-900 bg-zinc-50"
                          : "border-zinc-200 bg-white hover:border-zinc-300"
                      }`}
                    >
                      <input
                        type="radio"
                        name="bankTransactionId"
                        value={tx.id}
                        checked={checked}
                        onChange={() => setSelectedBankTxId(tx.id)}
                        className="mt-0.5 accent-zinc-900"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-xs text-zinc-700">
                            {tx.description}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-zinc-400">
                            Manual
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between font-mono text-[11px] tabular-nums text-zinc-400">
                          <span>
                            {tx.date} · {tx.externalRef}
                          </span>
                          <span className="text-zinc-700">
                            {formatMoney(tx.amount, tx.currency)}
                          </span>
                        </div>
                      </div>
                    </label>
                  );
                })}

                <label
                  className={`flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 transition-colors ${
                    selectedBankTxId === ""
                      ? "border-zinc-900 bg-zinc-50"
                      : "border-zinc-200 bg-white hover:border-zinc-300"
                  }`}
                >
                  <input
                    type="radio"
                    name="bankTransactionId"
                    value=""
                    checked={selectedBankTxId === ""}
                    onChange={() => setSelectedBankTxId("")}
                    className="accent-zinc-900"
                  />
                  <span className="text-xs text-zinc-600">
                    Sin pago asociado (solo guardar correcciones)
                  </span>
                </label>
              </div>
            </div>

            {saveError && (
              <p className="text-xs font-medium text-red-600">{saveError}</p>
            )}
          </div>

          {/* Sticky footer action */}
          <div className="border-t border-zinc-200 bg-white px-4 py-3">
            <button
              type="submit"
              disabled={isSaving}
              className="flex w-full items-center justify-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-zinc-800 active:bg-zinc-950 disabled:opacity-50"
            >
              {isSaving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Guardando...
                </>
              ) : selectedBankTxId ? (
                "Guardar y Aprobar Conciliación"
              ) : (
                "Guardar Correcciones"
              )}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function FieldInput({
  label,
  value,
  onChange,
  confidence,
  issues,
  type = "text",
  step,
  mono = false,
}: {
  label: string;
  value: string;
  onChange: (val: string) => void;
  confidence?: number;
  issues?: ValidationIssue[];
  type?: string;
  step?: string;
  mono?: boolean;
}) {
  const hasError = issues?.some((i) => i.severity === "error") ?? false;
  const hasWarning = !hasError && (issues?.length ?? 0) > 0;

  const pct =
    typeof confidence === "number" ? Math.round(confidence * 100) : null;
  const confidenceTextClass =
    pct === null
      ? ""
      : pct < 75
        ? "text-red-600"
        : pct < 90
          ? "text-amber-600"
          : "text-zinc-400";

  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <label className="text-[11px] font-medium text-zinc-600">{label}</label>
        {pct !== null && (
          <span
            className={`font-mono text-[11px] tabular-nums ${confidenceTextClass}`}
          >
            {pct}%
          </span>
        )}
      </div>
      <input
        type={type}
        step={step}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`w-full rounded-md border bg-white px-2.5 py-1.5 text-xs text-zinc-950 outline-none transition-colors ${
          hasError
            ? "border-red-400 focus:border-red-600"
            : hasWarning
              ? "border-amber-400 focus:border-amber-600"
              : "border-zinc-200 focus:border-zinc-900"
        } ${mono ? "font-mono tabular-nums" : ""}`}
      />
      {issues && issues.length > 0 && (
        <div className="mt-1 space-y-0.5">
          {issues.map((issue, idx) => (
            <p
              key={`${issue.code}-${idx}`}
              className={`text-xs leading-snug ${
                issue.severity === "error" ? "text-red-600" : "text-amber-700"
              }`}
            >
              {issue.message}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
