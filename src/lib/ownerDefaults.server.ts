import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { normalizeFieldConfig } from "@/lib/registrationValidation";

export function cleanOptionalText(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export interface OwnerTournamentPageDefaults {
  fieldConfig: Prisma.InputJsonValue | null;
  qrImageUrl: string | null;
  upiId: string | null;
}

/**
 * Fetch saved registration defaults (`defaultFieldConfig`, `defaultQrImageUrl`, `defaultUpiId`)
 * for a user so newly created tournament registration pages inherit them uniformly.
 */
export async function getOwnerTournamentPageDefaults(
  userId: string,
): Promise<OwnerTournamentPageDefaults> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      defaultFieldConfig: true,
      defaultQrImageUrl: true,
      defaultUpiId: true,
    },
  });

  return {
    fieldConfig: user?.defaultFieldConfig
      ? (normalizeFieldConfig(
          user.defaultFieldConfig as Record<string, string>,
        ) as unknown as Prisma.InputJsonValue)
      : null,
    qrImageUrl: cleanOptionalText(user?.defaultQrImageUrl),
    upiId: cleanOptionalText(user?.defaultUpiId),
  };
}
