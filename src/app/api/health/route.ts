import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

// Health-check для Docker/monitoring: приложение живо и отвечает БД.
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok", db: "up" });
  } catch {
    return NextResponse.json({ status: "ok", db: "down" }, { status: 503 });
  }
}
