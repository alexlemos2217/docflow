import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { bankTransactions, db } from "@/db";

export async function GET() {
  const transactions = await db.query.bankTransactions.findMany({
    orderBy: [desc(bankTransactions.date), desc(bankTransactions.createdAt)],
    with: {
      reconciliations: true,
    },
  });

  return NextResponse.json({ bankTransactions: transactions });
}
