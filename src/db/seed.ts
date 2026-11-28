import { config } from "dotenv";
config({ path: ".env.local" });
config({ path: ".env" });

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import {
  aiTelemetry,
  bankTransactions,
  documents,
  lineItems,
  reconciliations,
} from "./schema";

const DOC_IDS = {
  cleanAntel: "11111111-1111-4111-8111-111111111101",
  reviewPapeleria: "11111111-1111-4111-8111-111111111102",
  multiCandidateEstudio: "11111111-1111-4111-8111-111111111103",
} as const;

const LINE_ITEM_IDS = {
  antelFibra: "22222222-2222-4222-8222-222222222201",
  antelIpFija: "22222222-2222-4222-8222-222222222202",
  papeleriaResmas: "22222222-2222-4222-8222-222222222203",
  papeleriaToners: "22222222-2222-4222-8222-222222222204",
  estudioHonorarios: "22222222-2222-4222-8222-222222222205",
  estudioAuditoria: "22222222-2222-4222-8222-222222222206",
} as const;

const TX_IDS = {
  brouAntel: "33333333-3333-4333-8333-333333333301",
  itauEstudio1: "33333333-3333-4333-8333-333333333302",
  santanderEstudio2: "33333333-3333-4333-8333-333333333303",
  brouUte: "33333333-3333-4333-8333-333333333304",
  itauTiendaInglesa: "33333333-3333-4333-8333-333333333305",
} as const;

const REC_IDS = {
  antelMatch: "44444444-4444-4444-8444-444444444401",
  estudioCandidate1: "44444444-4444-4444-8444-444444444402",
  estudioCandidate2: "44444444-4444-4444-8444-444444444403",
} as const;

const TELEMETRY_IDS = {
  antel: "55555555-5555-4555-8555-555555555501",
  papeleria: "55555555-5555-4555-8555-555555555502",
  estudio: "55555555-5555-4555-8555-555555555503",
} as const;

async function seed() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set.");
  }

  const pool = new Pool({ connectionString });
  const db = drizzle(pool, { schema });

  try {
    console.log("Seeding DocFlow database (idempotent)...");

    // 1. Seed 3 Uruguayan invoices
    await db
      .insert(documents)
      .values([
        {
          id: DOC_IDS.cleanAntel,
          fileHash: "seed-sha256-antel-efactura-a00482910",
          fileName: "eFactura_ANTEL_A-00482910.pdf",
          vendorName: "ANTEL - Administración Nacional de Telecomunicaciones",
          rut: "211003420017",
          invoiceNumber: "A-00482910",
          issueDate: "2026-11-05",
          currency: "UYU",
          subtotal: "12500.00",
          taxRate: "22.00",
          taxAmount: "2750.00",
          total: "15250.00",
          status: "reconciled",
          confidenceJson: {
            overall: 0.99,
            vendorName: 0.99,
            rut: 0.99,
            invoiceNumber: 0.99,
            issueDate: 0.98,
            subtotal: 0.99,
            taxRate: 0.99,
            taxAmount: 0.99,
            total: 0.99,
          },
          validationIssuesJson: [],
        },
        {
          id: DOC_IDS.reviewPapeleria,
          fileHash: "seed-sha256-papeleria-mvd-a00012745",
          fileName: "factura_papeleria_montevideo_escaneada.jpg",
          vendorName: "Papelería Montevideo S.R.L.",
          rut: "21489203001",
          invoiceNumber: "A-00012745",
          issueDate: "2026-11-12",
          currency: "UYU",
          subtotal: "8400.00",
          taxRate: "22.00",
          taxAmount: "1548.00",
          total: "9948.00",
          status: "needs_review",
          confidenceJson: {
            overall: 0.74,
            vendorName: 0.93,
            rut: 0.61,
            invoiceNumber: 0.88,
            issueDate: 0.91,
            subtotal: 0.92,
            taxRate: 0.85,
            taxAmount: 0.58,
            total: 0.71,
          },
          validationIssuesJson: [
            {
              code: "INVALID_RUT_FORMAT",
              field: "rut",
              severity: "error",
              message:
                "El RUT uruguayo debe tener exactamente 12 dígitos numéricos válidos según DGI.",
              expected: "12 dígitos",
              actual: "21489203001 (11 dígitos)",
            },
            {
              code: "TAX_CALCULATION_MISMATCH",
              field: "taxAmount",
              severity: "error",
              message:
                "El IVA calculado (22% sobre UYU 8.400,00) debería ser UYU 1.848,00, pero se extrajo UYU 1.548,00.",
              expected: 1848.0,
              actual: 1548.0,
            },
          ],
        },
        {
          id: DOC_IDS.multiCandidateEstudio,
          fileHash: "seed-sha256-estudio-rio-de-la-plata-a00019482",
          fileName: "eFactura_Estudio_RioDeLaPlata_A-00019482.pdf",
          vendorName: "Estudio Contable Río de la Plata S.A.S.",
          rut: "218734120015",
          invoiceNumber: "A-00019482",
          issueDate: "2026-11-18",
          currency: "USD",
          subtotal: "1000.00",
          taxRate: "22.00",
          taxAmount: "220.00",
          total: "1220.00",
          status: "pending",
          confidenceJson: {
            overall: 0.96,
            vendorName: 0.97,
            rut: 0.98,
            invoiceNumber: 0.97,
            issueDate: 0.96,
            subtotal: 0.98,
            taxRate: 0.99,
            taxAmount: 0.98,
            total: 0.98,
          },
          validationIssuesJson: [
            {
              code: "MULTIPLE_BANK_CANDIDATES",
              field: "total",
              severity: "warning",
              message:
                "Se encontraron 2 movimientos bancarios candidatos por USD 1.220,00. Requiere selección manual.",
            },
          ],
        },
      ])
      .onConflictDoNothing({ target: documents.fileHash });

    // 2. Seed line items for the 3 invoices
    await db
      .insert(lineItems)
      .values([
        {
          id: LINE_ITEM_IDS.antelFibra,
          documentId: DOC_IDS.cleanAntel,
          description: "Servicio Fibra Empresarial Dedicada 500 Mbps",
          quantity: "1.000",
          unitPrice: "10500.00",
          total: "10500.00",
        },
        {
          id: LINE_ITEM_IDS.antelIpFija,
          documentId: DOC_IDS.cleanAntel,
          description: "Rango IP Fija Corporativa /29",
          quantity: "1.000",
          unitPrice: "2000.00",
          total: "2000.00",
        },
        {
          id: LINE_ITEM_IDS.papeleriaResmas,
          documentId: DOC_IDS.reviewPapeleria,
          description: "Resma Papel A4 75g Boreal (Caja x10)",
          quantity: "4.000",
          unitPrice: "1100.00",
          total: "4400.00",
        },
        {
          id: LINE_ITEM_IDS.papeleriaToners,
          documentId: DOC_IDS.reviewPapeleria,
          description: "Tóner Láser Negro Compatible HP 85A",
          quantity: "2.000",
          unitPrice: "2000.00",
          total: "4000.00",
        },
        {
          id: LINE_ITEM_IDS.estudioHonorarios,
          documentId: DOC_IDS.multiCandidateEstudio,
          description: "Honorarios liquidación mensual DGI / BPS",
          quantity: "1.000",
          unitPrice: "750.00",
          total: "750.00",
        },
        {
          id: LINE_ITEM_IDS.estudioAuditoria,
          documentId: DOC_IDS.multiCandidateEstudio,
          description: "Revisión trimestral de conciliaciones bancarias",
          quantity: "1.000",
          unitPrice: "250.00",
          total: "250.00",
        },
      ])
      .onConflictDoNothing({ target: lineItems.id });

    // 3. Seed 5 realistic Uruguayan bank transactions
    await db
      .insert(bankTransactions)
      .values([
        {
          id: TX_IDS.brouAntel,
          date: "2026-11-06",
          description: "TRANSF BROU ANTEL FACT A-00482910",
          amount: "15250.00",
          currency: "UYU",
          externalRef: "BROU-20261106-884120",
        },
        {
          id: TX_IDS.itauEstudio1,
          date: "2026-11-19",
          description: "TRANSF ITAU ESTUDIO RIO DE LA PLATA HON",
          amount: "1220.00",
          currency: "USD",
          externalRef: "ITAU-20261119-550912",
        },
        {
          id: TX_IDS.santanderEstudio2,
          date: "2026-11-21",
          description: "TRANSF SANTANDER SERVICIOS CONTABLES MVD",
          amount: "1220.00",
          currency: "USD",
          externalRef: "SANT-20261121-771304",
        },
        {
          id: TX_IDS.brouUte,
          date: "2026-11-14",
          description: "DEBITO AUTOMATICO UTE ENERGIA ELECTRICA",
          amount: "4890.00",
          currency: "UYU",
          externalRef: "BROU-20261114-312098",
        },
        {
          id: TX_IDS.itauTiendaInglesa,
          date: "2026-11-16",
          description: "COMPRA POS TIENDA INGLESA INSUMOS OFICINA",
          amount: "3150.00",
          currency: "UYU",
          externalRef: "ITAU-20261116-904511",
        },
      ])
      .onConflictDoNothing({ target: bankTransactions.externalRef });

    // 4. Seed reconciliations (1 confirmed + 2 candidate suggestions for invoice 3)
    await db
      .insert(reconciliations)
      .values([
        {
          id: REC_IDS.antelMatch,
          documentId: DOC_IDS.cleanAntel,
          bankTransactionId: TX_IDS.brouAntel,
          matchScore: 0.98,
          status: "confirmed",
          reviewedByHuman: true,
        },
        {
          id: REC_IDS.estudioCandidate1,
          documentId: DOC_IDS.multiCandidateEstudio,
          bankTransactionId: TX_IDS.itauEstudio1,
          matchScore: 0.89,
          status: "suggested",
          reviewedByHuman: false,
        },
        {
          id: REC_IDS.estudioCandidate2,
          documentId: DOC_IDS.multiCandidateEstudio,
          bankTransactionId: TX_IDS.santanderEstudio2,
          matchScore: 0.78,
          status: "suggested",
          reviewedByHuman: false,
        },
      ])
      .onConflictDoNothing({ target: reconciliations.id });

    // 5. Seed AI telemetry records
    await db
      .insert(aiTelemetry)
      .values([
        {
          id: TELEMETRY_IDS.antel,
          documentId: DOC_IDS.cleanAntel,
          model: "gemini-3.8-flash",
          latencyMs: 1420,
          promptTokens: 1680,
          completionTokens: 412,
          estimatedCostUsd: "0.000518",
          humanCorrectionsCount: 0,
        },
        {
          id: TELEMETRY_IDS.papeleria,
          documentId: DOC_IDS.reviewPapeleria,
          model: "gemini-3.8-flash",
          latencyMs: 2185,
          promptTokens: 2140,
          completionTokens: 498,
          estimatedCostUsd: "0.000664",
          humanCorrectionsCount: 2,
        },
        {
          id: TELEMETRY_IDS.estudio,
          documentId: DOC_IDS.multiCandidateEstudio,
          model: "gemini-3.8-flash",
          latencyMs: 1610,
          promptTokens: 1790,
          completionTokens: 445,
          estimatedCostUsd: "0.000557",
          humanCorrectionsCount: 0,
        },
      ])
      .onConflictDoNothing({ target: aiTelemetry.id });

    console.log("Seed completed successfully.");
  } finally {
    await pool.end();
  }
}

seed().catch((err) => {
  console.error("Failed to seed database:", err);
  process.exit(1);
});
