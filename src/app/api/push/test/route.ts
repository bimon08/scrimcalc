import { auth } from "@root/auth";
import { sendPushToUserIds } from "@/lib/webPush";

export async function POST() {
  const session = await auth();
  if (!session?.user?.id) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await sendPushToUserIds([session.user.id], {
    title: "ScrimCalc Notifications Ready",
    body: "You will now receive instant alerts when a team registers.",
    url: "/profile",
    tag: "scrimcalc-test",
  });

  return Response.json(result);
}
