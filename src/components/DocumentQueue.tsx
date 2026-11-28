"use client";

import type { DocumentFilter, DocumentRecord } from "./types";
import { formatMoney, getStatusMeta } from "./types";

interface DocumentQueueProps {
  documents: DocumentRecord[];
  selectedId: string | null;
  filter: DocumentFilter;
  onFilterChange: (filter: DocumentFilter) => void;
  onSelect: (id: string) => void;
  isLoading: boolean;
}

const FILTERS: { id: DocumentFilter; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "needs_review", label: "Revisión" },
  { id: "pending", label: "Pendiente" },
  { id: "reconciled", label: "Conciliado" },
];

export function DocumentQueue({
  documents,
  selectedId,
  filter,
  onFilterChange,
  onSelect,
  isLoading,
}: DocumentQueueProps) {
  const counts: Record<DocumentFilter, number> = {
    all: documents.length,
    needs_review: documents.filter((d) => d.status === "needs_review").length,
    pending: documents.filter((d) => d.status === "pending").length,
    reconciled: documents.filter((d) => d.status === "reconciled").length,
  };

  const filteredDocs =
    filter === "all"
      ? documents
      : documents.filter((doc) => doc.status === filter);

  return (
    <aside className="flex h-full flex-col border-b border-zinc-200 bg-white lg:border-r lg:border-b-0">
      <div className="border-b border-zinc-200 px-3 py-2.5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Documentos
          </h2>
          <span className="font-mono text-[11px] tabular-nums text-zinc-400">
            {filteredDocs.length}/{documents.length}
          </span>
        </div>

        <div className="flex flex-wrap gap-1">
          {FILTERS.map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onFilterChange(item.id)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  active
                    ? "border-zinc-900 bg-zinc-900 text-white"
                    : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-900"
                }`}
              >
                <span>{item.label}</span>
                <span className="font-mono text-[10px] tabular-nums opacity-70">
                  {counts[item.id]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 divide-y divide-zinc-200 overflow-y-auto">
        {isLoading ? (
          <div className="space-y-3 p-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-14 animate-pulse rounded-md bg-zinc-100"
              />
            ))}
          </div>
        ) : filteredDocs.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-xs font-medium text-zinc-700">
              Sin documentos en este filtro
            </p>
            <p className="mt-1 text-[11px] text-zinc-500">
              Subí una factura o seleccioná otra vista.
            </p>
          </div>
        ) : (
          filteredDocs.map((doc) => {
            const selected = doc.id === selectedId;
            const statusMeta = getStatusMeta(doc.status);
            const errorCount = (doc.validationIssuesJson ?? []).filter(
              (i) => i.severity === "error"
            ).length;

            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => onSelect(doc.id)}
                className={`relative block w-full px-3.5 py-2.5 text-left transition-colors ${
                  selected
                    ? "bg-zinc-100/90 before:absolute before:inset-y-0 before:left-0 before:w-[2px] before:bg-zinc-900"
                    : "bg-white hover:bg-zinc-50"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="line-clamp-1 text-xs font-medium text-zinc-950">
                    {doc.vendorName}
                  </p>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${statusMeta.badgeClass}`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`}
                    />
                    {statusMeta.label}
                  </span>
                </div>

                <div className="mt-1 flex items-center justify-between text-[11px]">
                  <span className="font-mono text-zinc-500">
                    {doc.invoiceNumber}
                  </span>
                  <span className="font-mono font-medium tabular-nums text-zinc-900">
                    {formatMoney(doc.total, doc.currency)}
                  </span>
                </div>

                <div className="mt-1 flex items-center justify-between text-[10px] text-zinc-400">
                  <span className="font-mono tabular-nums">{doc.issueDate}</span>
                  {errorCount > 0 ? (
                    <span className="font-medium text-red-600">
                      {errorCount} {errorCount === 1 ? "error" : "errores"}
                    </span>
                  ) : doc.status === "pending" &&
                    doc.reconciliations.length > 0 ? (
                    <span className="text-zinc-500">
                      {doc.reconciliations.length} candidatos
                    </span>
                  ) : null}
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
