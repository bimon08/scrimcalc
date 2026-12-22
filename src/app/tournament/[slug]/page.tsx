import { prisma } from "@/lib/prisma";
import TournamentRegistrationClient from "./TournamentRegistrationClient";

export const dynamic = "force-dynamic";

export default async function TournamentPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const page = await prisma.tournamentPage.findUnique({
    where: { slug },
    select: {
      name: true,
      subtitle: true,
      themeColor: true,
      backgroundUrl: true,
      particleStyle: true,
    },
  });

  return <TournamentRegistrationClient initialTheme={page} />;
}
