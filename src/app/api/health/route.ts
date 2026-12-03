import { NextResponse } from "next/server";
import { getAppPool } from "@/lib/db";

export async function GET() {
  const pool = getAppPool();
  if (!pool) {
    return NextResponse.json({ ok: true, database: "unconfigured" }, { status: 200 });
  }

  try {
    const res = await pool.query<{ ok: number }>("SELECT 1 AS ok");
    return NextResponse.json(
      { ok: res.rows[0]?.ok === 1, database: "connected" },
      { status: 200 },
    );
  } catch {
    return NextResponse.json({ ok: false, database: "error" }, { status: 503 });
  }
}
