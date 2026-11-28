"use client";

import type { DocumentRecord, LocalFilePreview } from "./types";
import { formatMoney } from "./types";

interface DocumentViewerProps {
  document: DocumentRecord | null;
  localPreview?: LocalFilePreview;
}

export function DocumentViewer({
  document,
  localPreview,
}: DocumentViewerProps) {
  if (!document) {
    return (
      <section className="flex h-full flex-col items-center justify-center border-b border-zinc-200 bg-[#FAFAFA] p-8 text-center lg:border-r lg:border-b-0">
        <p className="text-xs font-medium text-zinc-700">
          Seleccioná un documento de la cola
        </p>
        <p className="mt-1 max-w-xs text-[11px] text-zinc-500">
          Acá se mostrará el PDF/imagen original o la vista previa del
          comprobante inspeccionado.
        </p>
      </section>
    );
  }

  const issueByField = new Map<string, "error" | "warning">();
  for (const issue of document.validationIssuesJson ?? []) {
    const prev = issueByField.get(issue.field);
    if (!prev || issue.severity === "error") {
      issueByField.set(issue.field, issue.severity);
    }
  }

  const highlightClass = (field: string) => {
    const severity = issueByField.get(field);
    if (severity === "error") {
      return "rounded px-1.5 py-0.5 ring-1 ring-red-500/60 bg-red-50/50 text-red-950";
    }
    if (severity === "warning") {
      return "rounded px-1.5 py-0.5 ring-1 ring-amber-500/60 bg-amber-50/40 text-amber-950";
    }
    return "";
  };

  return (
    <section className="flex h-full flex-col overflow-hidden border-b border-zinc-200 bg-[#FAFAFA] lg:border-r lg:border-b-0">
      {/* Subtle document toolbar */}
      <div className="flex items-center justify-between border-b border-zinc-200 bg-white px-4 py-2">
        <span className="truncate font-mono text-xs text-zinc-700">
          {document.fileName}
        </span>
        <span className="shrink-0 font-mono text-[11px] text-zinc-400">
          {localPreview ? "Archivo original" : "Vista previa"}
        </span>
      </div>

      {/* Viewer canvas */}
      <div className="flex-1 overflow-y-auto p-6">
        {localPreview ? (
          localPreview.mimeType === "application/pdf" ? (
            <iframe
              src={localPreview.url}
              title={localPreview.fileName}
              className="h-full min-h-[580px] w-full rounded-md border border-zinc-200 bg-white"
            />
          ) : (
            <div className="flex h-full min-h-[540px] items-center justify-center rounded-md border border-zinc-200 bg-white p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={localPreview.url}
                alt={localPreview.fileName}
                className="max-h-[680px] max-w-full rounded object-contain"
              />
            </div>
          )
        ) : (
          /* Clean real-document e-Factura sheet without banners */
          <div className="mx-auto max-w-xl rounded-md border border-zinc-200 bg-white p-7 text-zinc-950 shadow-xs">
            {/* Invoice header */}
            <div className="flex items-start justify-between gap-4 border-b border-zinc-200 pb-5">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-widest text-zinc-400">
                  DGI · Comprobante Fiscal Electrónico
                </p>
                <h3
                  className={`mt-1.5 inline-block text-base font-semibold tracking-tight text-zinc-950 ${highlightClass("vendorName")}`}
                >
                  {document.vendorName}
                </h3>
                <div className="mt-2 flex items-center gap-2 text-xs text-zinc-600">
                  <span className="text-zinc-500">RUT Emisor</span>
                  <span
                    className={`font-mono font-medium tabular-nums text-zinc-900 ${highlightClass("rut")}`}
                  >
                    {document.rut}
                  </span>
                </div>
              </div>

              <div className="border-l border-zinc-200 pl-4 text-right">
                <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                  e-Factura
                </p>
                <p
                  className={`mt-1 inline-block font-mono text-sm font-semibold text-zinc-950 ${highlightClass("invoiceNumber")}`}
                >
                  {document.invoiceNumber}
                </p>
                <p
                  className={`mt-1 block font-mono text-[11px] tabular-nums text-zinc-500 ${highlightClass("issueDate")}`}
                >
                  {document.issueDate}
                </p>
              </div>
            </div>

            {/* Line items */}
            <div className="mt-6">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 text-[10px] uppercase tracking-wider text-zinc-400">
                  <tr>
                    <th className="pb-2 font-medium">Concepto</th>
                    <th className="pb-2 text-right font-medium">Cant.</th>
                    <th className="pb-2 text-right font-medium">Unitario</th>
                    <th className="pb-2 text-right font-medium">Importe</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {document.lineItems.length > 0 ? (
                    document.lineItems.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2.5 pr-3 text-zinc-800">
                          {item.description}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-zinc-500">
                          {Number(item.quantity).toFixed(0)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-zinc-500">
                          {Number(item.unitPrice).toLocaleString("es-UY", {
                            minimumFractionDigits: 2,
                          })}
                        </td>
                        <td className="py-2.5 pl-2 text-right font-mono font-medium tabular-nums text-zinc-900">
                          {Number(item.total).toLocaleString("es-UY", {
                            minimumFractionDigits: 2,
                          })}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan={4}
                        className="py-5 text-center text-zinc-400"
                      >
                        Sin ítems detallados
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Totals */}
            <div className="mt-6 flex justify-end">
              <div className="w-full max-w-[260px] space-y-2 border-t border-zinc-200 pt-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-500">Subtotal neto</span>
                  <span
                    className={`font-mono font-medium tabular-nums text-zinc-900 ${highlightClass("subtotal")}`}
                  >
                    {formatMoney(document.subtotal, document.currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-500">
                    IVA ({Number(document.taxRate).toFixed(0)}%)
                  </span>
                  <span
                    className={`font-mono font-medium tabular-nums text-zinc-900 ${highlightClass("taxAmount")}`}
                  >
                    {formatMoney(document.taxAmount, document.currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-zinc-200 pt-2.5 text-sm">
                  <span className="font-semibold text-zinc-950">Total</span>
                  <span
                    className={`font-mono font-semibold tabular-nums text-zinc-950 ${highlightClass("total")}`}
                  >
                    {formatMoney(document.total, document.currency)}
                  </span>
                </div>
              </div>
            </div>

            {/* Footer hash metadata */}
            <div className="mt-8 border-t border-zinc-100 pt-3 font-mono text-[10px] text-zinc-400">
              <div className="flex items-center justify-between gap-3">
                <span className="truncate">SHA-256: {document.fileHash}</span>
                <span className="shrink-0">{document.currency}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
