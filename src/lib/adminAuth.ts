import { NextResponse } from "next/server";
import { auth } from "@root/auth";

export const ADMIN_EMAIL = "bimonlangnongsiej@gmail.com";

export async function requireAdminSession(): Promise<
  { ok: true; email: string } | { ok: false; response: NextResponse }
> {
  const session = await auth();
  const email = session?.user?.email;
  if (!email || email !== ADMIN_EMAIL) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 403 }),
    };
  }
  return { ok: true, email };
}
