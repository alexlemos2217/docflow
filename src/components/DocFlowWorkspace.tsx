"use client";

import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { DocFlowHeader } from "./DocFlowHeader";
import { DocumentQueue } from "./DocumentQueue";
import { DocumentViewer } from "./DocumentViewer";
import { HumanReviewPanel } from "./HumanReviewPanel";
import { ObservabilityView } from "./ObservabilityView";
import { UploadInvoiceModal } from "./UploadInvoiceModal";
import type {
  ActiveTab,
  BankTransactionRecord,
  DocumentFilter,
  DocumentRecord,
  LocalFilePreview,
  TelemetrySummary,
} from "./types";

interface DocFlowWorkspaceProps {
  activeModel: string;
}

export function DocFlowWorkspace({ activeModel }: DocFlowWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>("review");
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [bankTransactions, setBankTransactions] = useState<
    BankTransactionRecord[]
  >([]);
  const [telemetry, setTelemetry] = useState<TelemetrySummary | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<DocumentFilter>("all");
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [localPreviews, setLocalPreviews] = useState<
    Record<string, LocalFilePreview>
  >({});
  const [toast, setToast] = useState<{
    message: string;
    tone: "success" | "warning";
  } | null>(null);

  const showToast = useCallback(
    (message: string, tone: "success" | "warning" = "success") => {
      setToast({ message, tone });
      setTimeout(() => {
        setToast((prev) => (prev?.message === message ? null : prev));
      }, 3800);
    },
    []
  );

  const fetchWorkspaceData = useCallback(async () => {
    const [docsRes, txRes, telRes] = await Promise.all([
      fetch("/api/documents", { cache: "no-store" }),
      fetch("/api/bank-transactions", { cache: "no-store" }),
      fetch("/api/telemetry", { cache: "no-store" }),
    ]);

    if (!docsRes.ok || !txRes.ok || !telRes.ok) {
      throw new Error(
        "No se pudo conectar con la base de datos. Verificá que PostgreSQL esté corriendo (docker compose up -d)."
      );
    }

    const [docsJson, txJson, telJson] = await Promise.all([
      docsRes.json(),
      txRes.json(),
      telRes.json(),
    ]);

    return {
      fetchedDocs: (docsJson.documents ?? []) as DocumentRecord[],
      fetchedBankTransactions: (txJson.bankTransactions ??
        []) as BankTransactionRecord[],
      fetchedTelemetry: telJson as TelemetrySummary,
    };
  }, []);

  const applyWorkspaceData = useCallback(
    (
      data: {
        fetchedDocs: DocumentRecord[];
        fetchedBankTransactions: BankTransactionRecord[];
        fetchedTelemetry: TelemetrySummary;
      },
      preferredSelectedId?: string
    ) => {
      setLoadError(null);
      setDocuments(data.fetchedDocs);
      setBankTransactions(data.fetchedBankTransactions);
      setTelemetry(data.fetchedTelemetry);
      setSelectedId((prev) => {
        if (
          preferredSelectedId &&
          data.fetchedDocs.some((d) => d.id === preferredSelectedId)
        ) {
          return preferredSelectedId;
        }
        if (prev && data.fetchedDocs.some((d) => d.id === prev)) {
          return prev;
        }
        return data.fetchedDocs[0]?.id ?? null;
      });
    },
    []
  );

  const refreshData = useCallback(
    async (preferredSelectedId?: string) => {
      try {
        const data = await fetchWorkspaceData();
        applyWorkspaceData(data, preferredSelectedId);
      } catch (err) {
        setLoadError(
          err instanceof Error
            ? err.message
            : "Error inesperado al cargar los datos de DocFlow."
        );
      } finally {
        setIsLoading(false);
      }
    },
    [applyWorkspaceData, fetchWorkspaceData]
  );

  useEffect(() => {
    let cancelled = false;

    fetchWorkspaceData()
      .then((data) => {
        if (!cancelled) {
          applyWorkspaceData(data);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(
            err instanceof Error
              ? err.message
              : "Error inesperado al cargar los datos de DocFlow."
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [applyWorkspaceData, fetchWorkspaceData]);

  const selectedDocument =
    documents.find((doc) => doc.id === selectedId) ?? null;

  const handleExtracted = (
    doc: DocumentRecord,
    preview: LocalFilePreview
  ) => {
    setLocalPreviews((prev) => ({ ...prev, [doc.id]: preview }));
    setFilter("all");
    setActiveTab("review");
    void refreshData(doc.id);
    showToast(
      `Factura ${doc.invoiceNumber} extraída y agregada a la cola.`,
      "success"
    );
  };

  const handleSelectDuplicate = (doc: DocumentRecord) => {
    setFilter("all");
    setActiveTab("review");
    setSelectedId(doc.id);
    showToast(
      `Mostrando documento existente: ${doc.vendorName} (${doc.invoiceNumber}).`,
      "warning"
    );
  };

  const handleSaved = (
    updatedDoc: DocumentRecord,
    modifiedFieldsCount: number
  ) => {
    void refreshData(updatedDoc.id);
    const suffix =
      modifiedFieldsCount > 0
        ? ` (${modifiedFieldsCount} ${modifiedFieldsCount === 1 ? "campo corregido" : "campos corregidos"})`
        : "";
    showToast(
      updatedDoc.status === "reconciled"
        ? `Factura ${updatedDoc.invoiceNumber} conciliada${suffix}.`
        : `Cambios guardados en ${updatedDoc.invoiceNumber}${suffix}.`,
      "success"
    );
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#FAFAFA] text-[#09090B]">
      <DocFlowHeader
        activeTab={activeTab}
        onTabChange={setActiveTab}
        documents={documents}
        telemetry={telemetry}
        activeModel={activeModel}
        onOpenUpload={() => setUploadOpen(true)}
      />

      {loadError && (
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void refreshData()}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50"
          >
            <RefreshCw className="h-3 w-3" />
            Reintentar
          </button>
        </div>
      )}

      <main className="min-h-0 flex-1">
        {activeTab === "review" ? (
          <div className="grid h-full grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)_390px]">
            <DocumentQueue
              documents={documents}
              selectedId={selectedId}
              filter={filter}
              onFilterChange={setFilter}
              onSelect={setSelectedId}
              isLoading={isLoading}
            />

            <DocumentViewer
              document={selectedDocument}
              localPreview={
                selectedDocument ? localPreviews[selectedDocument.id] : undefined
              }
            />

            <HumanReviewPanel
              key={
                selectedDocument
                  ? `${selectedDocument.id}-${selectedDocument.updatedAt}`
                  : "empty"
              }
              document={selectedDocument}
              bankTransactions={bankTransactions}
              onSaved={handleSaved}
            />
          </div>
        ) : (
          <ObservabilityView documents={documents} telemetry={telemetry} />
        )}
      </main>

      <UploadInvoiceModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onExtracted={handleExtracted}
        onSelectDuplicate={handleSelectDuplicate}
      />

      {toast && (
        <div className="fixed right-4 bottom-4 z-50">
          <div
            className={`rounded-md border px-3.5 py-2 text-xs font-medium shadow-md ${
              toast.tone === "success"
                ? "border-zinc-800 bg-zinc-900 text-white"
                : "border-amber-300 bg-amber-50 text-amber-950"
            }`}
          >
            {toast.message}
          </div>
        </div>
      )}
    </div>
  );
}
