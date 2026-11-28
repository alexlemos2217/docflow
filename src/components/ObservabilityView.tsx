"use client";

import type { DocumentRecord, TelemetrySummary } from "./types";
import { formatUsd } from "./types";

interface ObservabilityViewProps {
  documents: DocumentRecord[];
  telemetry: TelemetrySummary | null;
}

export function ObservabilityView({
  documents,
  telemetry,
}: ObservabilityViewProps) {
  const rows = documents
    .flatMap((doc) =>
      doc.aiTelemetry.map((run) => ({
        ...run,
        vendorName: doc.vendorName,
        invoiceNumber: doc.invoiceNumber,
        fileName: doc.fileName,
      }))
    )
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

  const correctionRate = telemetry?.humanCorrectionRate ?? 0;
  const zeroTouchPrecision = Math.max(0, (1 - correctionRate) * 100);
  const totalTokens =
    (telemetry?.totalPromptTokens ?? 0) +
    (telemetry?.totalCompletionTokens ?? 0);

  return (
    <div className="h-full overflow-y-auto bg-[#FAFAFA]">
      <div className="mx-auto max-w-6xl space-y-5 p-6">
        {/* Flat summary metrics strip — no decorative icons */}
        <div className="grid grid-cols-1 divide-y divide-zinc-200 rounded-md border border-zinc-200 bg-white sm:grid-cols-5 sm:divide-x sm:divide-y-0">
          <MetricCell
            label="Precisión sin edición"
            value={`${zeroTouchPrecision.toFixed(1)}%`}
            sublabel={`${telemetry?.runsWithHumanCorrections ?? 0} de ${telemetry?.totalRuns ?? 0} corregidas`}
            accent="text-emerald-700"
          />
          <MetricCell
            label="Latencia promedio"
            value={`${Math.round(telemetry?.avgLatencyMs ?? 0)} ms`}
            sublabel="End-to-end"
          />
          <MetricCell
            label="Costo acumulado"
            value={formatUsd(telemetry?.totalEstimatedCostUsd ?? 0)}
            sublabel="USD estimado"
          />
          <MetricCell
            label="Tokens totales"
            value={totalTokens.toLocaleString("es-UY")}
            sublabel={`${(telemetry?.totalPromptTokens ?? 0).toLocaleString("es-UY")} in · ${(telemetry?.totalCompletionTokens ?? 0).toLocaleString("es-UY")} out`}
          />
          <MetricCell
            label="Correcciones humanas"
            value={String(telemetry?.totalHumanCorrections ?? 0)}
            sublabel={`Tasa: ${(correctionRate * 100).toFixed(1)}%`}
          />
        </div>

        {/* ai_telemetry table */}
        <div className="overflow-hidden rounded-md border border-zinc-200 bg-white">
          <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
            <h2 className="text-xs font-semibold text-zinc-950">
              Historial de ejecuciones (ai_telemetry)
            </h2>
            <span className="font-mono text-[11px] tabular-nums text-zinc-500">
              {rows.length} {rows.length === 1 ? "registro" : "registros"}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-[#FAFAFA] text-[11px] text-zinc-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Documento</th>
                  <th className="px-4 py-2.5 font-medium">Modelo</th>
                  <th className="px-4 py-2.5 text-right font-medium">
                    Latencia
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium">
                    Tokens (Prompt / Out)
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium">
                    Costo USD
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium">
                    Correcciones
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium">Fecha</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-10 text-center text-zinc-500"
                    >
                      Sin registros en ai_telemetry.
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr key={row.id} className="hover:bg-zinc-50">
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-zinc-950">
                          {row.vendorName}
                        </p>
                        <p className="font-mono text-[11px] text-zinc-500">
                          {row.invoiceNumber} · {row.fileName}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-600">
                        {row.model}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-900">
                        {row.latencyMs.toLocaleString("es-UY")} ms
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-600">
                        {row.promptTokens.toLocaleString("es-UY")} /{" "}
                        {row.completionTokens.toLocaleString("es-UY")}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-900">
                        {formatUsd(row.estimatedCostUsd)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        <span
                          className={
                            row.humanCorrectionsCount === 0
                              ? "text-emerald-700"
                              : "font-medium text-amber-700"
                          }
                        >
                          {row.humanCorrectionsCount}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[11px] tabular-nums text-zinc-500">
                        {new Date(row.createdAt).toLocaleString("es-UY", {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

function MetricCell({
  label,
  value,
  sublabel,
  accent = "text-zinc-950",
}: {
  label: string;
  value: string;
  sublabel: string;
  accent?: string;
}) {
  return (
    <div className="px-4 py-3.5">
      <p className="text-[11px] text-zinc-500">{label}</p>
      <p
        className={`mt-1 font-mono text-xl font-semibold tracking-tight tabular-nums ${accent}`}
      >
        {value}
      </p>
      <p className="mt-0.5 text-[11px] text-zinc-400">{sublabel}</p>
    </div>
  );
}
