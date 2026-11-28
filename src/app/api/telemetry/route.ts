import { count, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { aiTelemetry, db, documents } from "@/db";

export async function GET() {
  const [docSummary] = await db
    .select({
      totalDocuments: count(documents.id),
    })
    .from(documents);

  const [telemetrySummary] = await db
    .select({
      totalRuns: count(aiTelemetry.id),
      avgLatencyMs: sql<number>`coalesce(round(avg(${aiTelemetry.latencyMs})::numeric, 2), 0)::float8`,
      totalEstimatedCostUsd: sql<number>`coalesce(sum(${aiTelemetry.estimatedCostUsd}), 0)::float8`,
      totalPromptTokens: sql<number>`coalesce(sum(${aiTelemetry.promptTokens}), 0)::int`,
      totalCompletionTokens: sql<number>`coalesce(sum(${aiTelemetry.completionTokens}), 0)::int`,
      totalHumanCorrections: sql<number>`coalesce(sum(${aiTelemetry.humanCorrectionsCount}), 0)::int`,
      runsWithHumanCorrections: sql<number>`count(*) filter (where ${aiTelemetry.humanCorrectionsCount} > 0)::int`,
    })
    .from(aiTelemetry);

  const totalDocuments = docSummary?.totalDocuments ?? 0;
  const totalRuns = telemetrySummary?.totalRuns ?? 0;
  const runsWithHumanCorrections =
    telemetrySummary?.runsWithHumanCorrections ?? 0;
  const humanCorrectionRate =
    totalRuns > 0
      ? Number((runsWithHumanCorrections / totalRuns).toFixed(4))
      : 0;

  return NextResponse.json({
    totalDocuments,
    totalRuns,
    avgLatencyMs: telemetrySummary?.avgLatencyMs ?? 0,
    totalEstimatedCostUsd: Number(
      (telemetrySummary?.totalEstimatedCostUsd ?? 0).toFixed(6)
    ),
    totalPromptTokens: telemetrySummary?.totalPromptTokens ?? 0,
    totalCompletionTokens: telemetrySummary?.totalCompletionTokens ?? 0,
    totalHumanCorrections: telemetrySummary?.totalHumanCorrections ?? 0,
    runsWithHumanCorrections,
    humanCorrectionRate,
  });
}
