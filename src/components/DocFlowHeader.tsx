"use client";

import { Upload } from "lucide-react";
import type { ActiveTab, DocumentRecord, TelemetrySummary } from "./types";
import { formatUsd } from "./types";

interface DocFlowHeaderProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  documents: DocumentRecord[];
  telemetry: TelemetrySummary | null;
  activeModel: string;
  onOpenUpload: () => void;
}

export function DocFlowHeader({
  activeTab,
  onTabChange,
  documents,
  telemetry,
  activeModel,
  onOpenUpload,
}: DocFlowHeaderProps) {
  const totalDocs = telemetry?.totalDocuments ?? documents.length;
  const pendingOrReview = documents.filter(
    (d) => d.status === "pending" || d.status === "needs_review"
  ).length;
  const reconciledCount = documents.filter(
    (d) => d.status === "reconciled"
  ).length;
  const avgLatencyMs = telemetry?.avgLatencyMs ?? 0;
  const totalCostUsd = telemetry?.totalEstimatedCostUsd ?? 0;

  return (
    <header className="shrink-0 border-b border-zinc-200 bg-white">
      {/* Primary bar */}
      <div className="flex h-12 items-center justify-between gap-4 px-4">
        <div className="flex h-full items-center gap-5">
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-semibold tracking-tight text-zinc-950">
              DocFlow
            </span>
            <span className="text-zinc-300">/</span>
            <span className="font-mono text-xs text-zinc-500">
              {activeModel}
            </span>
          </div>

          <nav
            aria-label="Vistas principales"
            className="flex h-full items-center gap-1"
          >
            <button
              type="button"
              onClick={() => onTabChange("review")}
              className={`relative flex h-full items-center px-2.5 text-xs font-medium transition-colors ${
                activeTab === "review"
                  ? "text-zinc-950 after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-zinc-950"
                  : "text-zinc-500 hover:text-zinc-900"
              }`}
            >
              Revisión y Conciliación
            </button>
            <button
              type="button"
              onClick={() => onTabChange("observability")}
              className={`relative flex h-full items-center px-2.5 text-xs font-medium transition-colors ${
                activeTab === "observability"
                  ? "text-zinc-950 after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-zinc-950"
                  : "text-zinc-500 hover:text-zinc-900"
              }`}
            >
              Observabilidad IA
            </button>
          </nav>
        </div>

        <button
          type="button"
          onClick={onOpenUpload}
          className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-zinc-800 active:bg-zinc-950"
        >
          <Upload className="h-3.5 w-3.5" />
          Subir factura
        </button>
      </div>

      {/* Compact KPI strip — no decorative icons */}
      <div className="grid grid-cols-2 divide-x divide-zinc-200 border-t border-zinc-200 bg-[#FAFAFA] sm:grid-cols-5">
        <KpiCell label="Documentos" value={String(totalDocs)} />
        <KpiCell
          label="Pendientes / Revisión"
          value={String(pendingOrReview)}
          valueClass={pendingOrReview > 0 ? "text-amber-700" : "text-zinc-950"}
        />
        <KpiCell
          label="Conciliados"
          value={String(reconciledCount)}
          valueClass="text-emerald-700"
        />
        <KpiCell
          label="Latencia prom."
          value={`${Math.round(avgLatencyMs)} ms`}
        />
        <KpiCell label="Costo estimado" value={formatUsd(totalCostUsd)} />
      </div>
    </header>
  );
}

function KpiCell({
  label,
  value,
  valueClass = "text-zinc-950",
}: {
  label: string;
  value: string;
  valueClass?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-2 px-4 py-1.5">
      <span className="truncate text-[11px] text-zinc-500">{label}</span>
      <span
        className={`font-mono text-xs font-semibold tabular-nums ${valueClass}`}
      >
        {value}
      </span>
    </div>
  );
}
