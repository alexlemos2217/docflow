"use client";

import { AlertCircle, FileUp, Loader2, X } from "lucide-react";
import { useRef, useState } from "react";
import type { DocumentRecord, LocalFilePreview } from "./types";

interface UploadInvoiceModalProps {
  open: boolean;
  onClose: () => void;
  onExtracted: (doc: DocumentRecord, preview: LocalFilePreview) => void;
  onSelectDuplicate: (doc: DocumentRecord) => void;
}

const ACCEPTED_TYPES = "application/pdf,image/jpeg,image/png,image/webp";

export function UploadInvoiceModal({
  open,
  onClose,
  onExtracted,
  onSelectDuplicate,
}: UploadInvoiceModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [duplicateDoc, setDuplicateDoc] = useState<DocumentRecord | null>(null);

  if (!open) return null;

  const resetState = () => {
    setErrorMessage(null);
    setDuplicateDoc(null);
    setSelectedFileName(null);
  };

  const handleClose = () => {
    if (isUploading) return;
    resetState();
    onClose();
  };

  const uploadFile = async (file: File) => {
    resetState();
    setSelectedFileName(file.name);
    setIsUploading(true);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/documents/extract", {
        method: "POST",
        body: formData,
      });

      const rawBody = await res.text();
      let data: { error?: string; document?: DocumentRecord } = {};
      if (rawBody) {
        try {
          data = JSON.parse(rawBody) as {
            error?: string;
            document?: DocumentRecord;
          };
        } catch {
          data = { error: rawBody.slice(0, 240) };
        }
      }

      if (res.status === 409) {
        setDuplicateDoc(data.document ?? null);
        setErrorMessage(
          data.error ||
            "Este archivo ya fue procesado anteriormente (duplicado por SHA-256)."
        );
        return;
      }

      if (!res.ok) {
        setErrorMessage(
          data.error ||
            `Error ${res.status} (${res.statusText || "Error del servidor"}) al procesar el documento.`
        );
        return;
      }

      if (!data.document) {
        setErrorMessage(
          "El servidor respondió correctamente pero no devolvió el documento procesado."
        );
        return;
      }

      const previewUrl = URL.createObjectURL(file);
      onExtracted(data.document, {
        url: previewUrl,
        mimeType: file.type,
        fileName: file.name,
      });
      resetState();
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? `Error de conexión: ${err.message}`
          : "Error de red al conectar con /api/documents/extract."
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void uploadFile(file);
    }
    e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void uploadFile(file);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
    >
      <div className="w-full max-w-md rounded-md border border-zinc-200 bg-white shadow-lg">
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
          <h2
            id="upload-modal-title"
            className="text-sm font-semibold text-zinc-950"
          >
            Subir comprobante
          </h2>
          <button
            type="button"
            onClick={handleClose}
            disabled={isUploading}
            className="rounded-md p-1 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-40"
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => !isUploading && inputRef.current?.click()}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-md border border-dashed px-6 py-9 text-center transition-colors ${
              isDragging
                ? "border-zinc-900 bg-zinc-50"
                : "border-zinc-300 bg-[#FAFAFA] hover:border-zinc-400 hover:bg-zinc-50"
            } ${isUploading ? "pointer-events-none opacity-75" : ""}`}
          >
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPTED_TYPES}
              onChange={handleFileChange}
              className="hidden"
            />

            {isUploading ? (
              <>
                <Loader2 className="mb-2.5 h-6 w-6 animate-spin text-zinc-700" />
                <p className="text-xs font-medium text-zinc-950">
                  Procesando comprobante...
                </p>
                <p className="mt-1 font-mono text-[11px] text-zinc-500">
                  {selectedFileName}
                </p>
              </>
            ) : (
              <>
                <FileUp className="mb-2.5 h-6 w-6 text-zinc-400" />
                <p className="text-xs font-medium text-zinc-900">
                  Arrastrá un archivo o hacé clic para buscar
                </p>
                <p className="mt-1 text-[11px] text-zinc-500">
                  PDF, JPG, PNG o WEBP · Detección automática de duplicados
                  SHA-256
                </p>
              </>
            )}
          </div>

          {errorMessage && (
            <div
              className={`mt-3 rounded-md border p-3 text-xs ${
                duplicateDoc
                  ? "border-amber-200 bg-amber-50 text-amber-900"
                  : "border-red-200 bg-red-50 text-red-800"
              }`}
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="flex-1">
                  <p className="font-medium">
                    {duplicateDoc
                      ? "Documento duplicado (409 Conflict)"
                      : "Error al procesar"}
                  </p>
                  <p className="mt-0.5 text-[11px] opacity-90">
                    {errorMessage}
                  </p>

                  {duplicateDoc && (
                    <div className="mt-2.5 flex items-center justify-between gap-2 rounded border border-amber-200 bg-white px-2.5 py-2">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-zinc-950">
                          {duplicateDoc.vendorName}
                        </p>
                        <p className="truncate font-mono text-[11px] text-zinc-500">
                          {duplicateDoc.invoiceNumber} · {duplicateDoc.fileName}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectDuplicate(duplicateDoc);
                          resetState();
                          onClose();
                        }}
                        className="shrink-0 rounded-md bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-zinc-800"
                      >
                        Abrir
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
