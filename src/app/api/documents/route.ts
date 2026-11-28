import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, documents } from "@/db";

export async function GET() {
  const rows = await db.query.documents.findMany({
    orderBy: [desc(documents.createdAt)],
    with: {
      lineItems: true,
      reconciliations: {
        with: {
          bankTransaction: true,
        },
      },
      aiTelemetry: true,
    },
  });

  return NextResponse.json({ documents: rows });
}
