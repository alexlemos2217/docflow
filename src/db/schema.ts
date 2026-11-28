import { relations } from "drizzle-orm";
import {
  boolean,
  date,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const documentStatusEnum = pgEnum("document_status", [
  "pending",
  "needs_review",
  "reconciled",
  "rejected",
]);

export const reconciliationStatusEnum = pgEnum("reconciliation_status", [
  "suggested",
  "confirmed",
  "rejected",
]);

export type DocumentStatus = (typeof documentStatusEnum.enumValues)[number];
export type ReconciliationStatus =
  (typeof reconciliationStatusEnum.enumValues)[number];

export interface ConfidenceScores {
  overall?: number;
  vendorName?: number;
  rut?: number;
  invoiceNumber?: number;
  issueDate?: number;
  subtotal?: number;
  taxRate?: number;
  taxAmount?: number;
  total?: number;
  [field: string]: number | undefined;
}

export interface ValidationIssue {
  code: string;
  field: string;
  severity: "error" | "warning";
  message: string;
  expected?: string | number;
  actual?: string | number;
}

export const documents = pgTable("documents", {
  id: uuid("id").defaultRandom().primaryKey(),
  fileHash: text("file_hash").notNull().unique(),
  fileName: text("file_name").notNull(),
  vendorName: text("vendor_name").notNull(),
  rut: text("rut").notNull(),
  invoiceNumber: text("invoice_number").notNull(),
  issueDate: date("issue_date", { mode: "string" }).notNull(),
  currency: text("currency").notNull().default("UYU"),
  subtotal: numeric("subtotal", { precision: 14, scale: 2 }).notNull(),
  taxRate: numeric("tax_rate", { precision: 5, scale: 2 }).notNull(),
  taxAmount: numeric("tax_amount", { precision: 14, scale: 2 }).notNull(),
  total: numeric("total", { precision: 14, scale: 2 }).notNull(),
  status: documentStatusEnum("status").notNull().default("pending"),
  confidenceJson: jsonb("confidence_json")
    .$type<ConfidenceScores>()
    .notNull()
    .default({}),
  validationIssuesJson: jsonb("validation_issues_json")
    .$type<ValidationIssue[]>()
    .notNull()
    .default([]),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

export const lineItems = pgTable("line_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  documentId: uuid("document_id")
    .notNull()
    .references(() => documents.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  quantity: numeric("quantity", { precision: 12, scale: 3 }).notNull(),
  unitPrice: numeric("unit_price", { precision: 14, scale: 2 }).notNull(),
  total: numeric("total", { precision: 14, scale: 2 }).notNull(),
});

export const bankTransactions = pgTable("bank_transactions", {
  id: uuid("id").defaultRandom().primaryKey(),
  date: date("date", { mode: "string" }).notNull(),
  description: text("description").notNull(),
  amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
  currency: text("currency").notNull().default("UYU"),
  externalRef: text("external_ref").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const reconciliations = pgTable(
  "reconciliations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    bankTransactionId: uuid("bank_transaction_id")
      .notNull()
      .references(() => bankTransactions.id, { onDelete: "cascade" }),
    matchScore: real("match_score").notNull(),
    status: reconciliationStatusEnum("status").notNull().default("suggested"),
    reviewedByHuman: boolean("reviewed_by_human").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("reconciliations_doc_tx_unique_idx").on(
      table.documentId,
      table.bankTransactionId
    ),
  ]
);

export const aiTelemetry = pgTable("ai_telemetry", {
  id: uuid("id").defaultRandom().primaryKey(),
  documentId: uuid("document_id")
    .notNull()
    .references(() => documents.id, { onDelete: "cascade" }),
  model: text("model").notNull(),
  latencyMs: integer("latency_ms").notNull(),
  promptTokens: integer("prompt_tokens").notNull(),
  completionTokens: integer("completion_tokens").notNull(),
  estimatedCostUsd: numeric("estimated_cost_usd", {
    precision: 10,
    scale: 6,
  }).notNull(),
  humanCorrectionsCount: integer("human_corrections_count")
    .notNull()
    .default(0),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const documentsRelations = relations(documents, ({ many }) => ({
  lineItems: many(lineItems),
  reconciliations: many(reconciliations),
  aiTelemetry: many(aiTelemetry),
}));

export const lineItemsRelations = relations(lineItems, ({ one }) => ({
  document: one(documents, {
    fields: [lineItems.documentId],
    references: [documents.id],
  }),
}));

export const bankTransactionsRelations = relations(
  bankTransactions,
  ({ many }) => ({
    reconciliations: many(reconciliations),
  })
);

export const reconciliationsRelations = relations(
  reconciliations,
  ({ one }) => ({
    document: one(documents, {
      fields: [reconciliations.documentId],
      references: [documents.id],
    }),
    bankTransaction: one(bankTransactions, {
      fields: [reconciliations.bankTransactionId],
      references: [bankTransactions.id],
    }),
  })
);

export const aiTelemetryRelations = relations(aiTelemetry, ({ one }) => ({
  document: one(documents, {
    fields: [aiTelemetry.documentId],
    references: [documents.id],
  }),
}));

export type Document = typeof documents.$inferSelect;
export type NewDocument = typeof documents.$inferInsert;
export type LineItem = typeof lineItems.$inferSelect;
export type NewLineItem = typeof lineItems.$inferInsert;
export type BankTransaction = typeof bankTransactions.$inferSelect;
export type NewBankTransaction = typeof bankTransactions.$inferInsert;
export type Reconciliation = typeof reconciliations.$inferSelect;
export type NewReconciliation = typeof reconciliations.$inferInsert;
export type AiTelemetry = typeof aiTelemetry.$inferSelect;
export type NewAiTelemetry = typeof aiTelemetry.$inferInsert;
