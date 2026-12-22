"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff, ChevronRight, Send } from "lucide-react";
import { toast } from "sonner";
import { authFetch } from "@/lib/authFetch";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

export function PushNotificationsCard() {
  const [open, setOpen] = useState(false);
  const [supported, setSupported] = useState(true);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [vapidKey, setVapidKey] = useState<string | null>(
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null,
  );

  useEffect(() => {
    const ok =
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window;
    setSupported(ok);
    if (!ok) return;

    setPermission(Notification.permission);

    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => {
        setSubscribed(Boolean(sub));
      })
      .catch(() => {});

    if (!vapidKey) {
      authFetch("/api/push/subscribe")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.vapidPublicKey) setVapidKey(d.vapidPublicKey);
        })
        .catch(() => {});
    }
  }, [vapidKey]);

  const enablePush = async () => {
    if (!supported) {
      toast.error("Push notifications are not supported in this browser");
      return;
    }
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== "granted") {
        toast.error("Notification permission was blocked");
        return;
      }

      let key = vapidKey;
      if (!key) {
        const res = await authFetch("/api/push/subscribe");
        const data = await res.json().catch(() => null);
        key = data?.vapidPublicKey ?? null;
        if (key) setVapidKey(key);
      }
      if (!key) {
        toast.error("Push notifications are not configured on the server yet");
        return;
      }

      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      const sub =
        existing ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(key) as BufferSource,
        }));

      const saveRes = await authFetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
      });
      if (!saveRes.ok) {
        throw new Error("Failed to save subscription");
      }

      setSubscribed(true);
      toast.success("Registration alerts enabled!");
    } catch (err) {
      console.error("Enable push error:", err);
      toast.error(
        "Could not enable push. In Brave, check Settings → Privacy → Use Google services for push messaging.",
      );
    } finally {
      setBusy(false);
    }
  };

  const disablePush = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      const endpoint = sub?.endpoint;
      if (sub) {
        await sub.unsubscribe();
      }
      await authFetch("/api/push/subscribe", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint }),
      });
      setSubscribed(false);
      toast.success("Registration alerts disabled");
    } catch {
      toast.error("Failed to disable notifications");
    } finally {
      setBusy(false);
    }
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      const res = await authFetch("/api/push/test", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.sent > 0) {
        toast.success("Test notification sent!");
      } else {
        toast.error("No active subscription received the test");
      }
    } catch {
      toast.error("Failed to send test notification");
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full flex items-center gap-3 py-3.5 px-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-sm font-semibold hover:bg-emerald-500/15 transition-colors"
      >
        {subscribed ? <Bell className="h-4 w-4 shrink-0" /> : <BellOff className="h-4 w-4 shrink-0" />}
        <span className="flex-1 text-left">Registration Alerts</span>
        <span
          className="text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0"
          style={{
            background: subscribed ? "rgba(16,185,129,0.18)" : "rgba(255,255,255,0.06)",
            color: subscribed ? "#6ee7b7" : "#a1a1aa",
          }}
        >
          {subscribed ? "On" : "Off"}
        </span>
        <ChevronRight className={`h-4 w-4 transition-transform ${open ? "rotate-90" : ""}`} />
      </button>

      {open && (
        <div className="px-4 py-3 rounded-xl bg-zinc-900 border border-zinc-800 space-y-3">
          <p className="text-[11px] text-zinc-400">
            Get an instant browser notification whenever a team registers for your tournament.
          </p>

          {!supported && (
            <p className="text-[11px] text-amber-400">
              Web Push is not supported in this browser.
            </p>
          )}

          {supported && permission === "denied" && (
            <p className="text-[11px] text-red-400">
              Notifications are blocked for this site. Allow notifications in Brave site settings and try again.
            </p>
          )}

          {supported && (
            <div className="flex items-center gap-2">
              {subscribed ? (
                <>
                  <button
                    type="button"
                    onClick={sendTest}
                    disabled={testing}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-semibold hover:bg-emerald-500/20 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {testing ? "Sending…" : "Send Test"}
                  </button>
                  <button
                    type="button"
                    onClick={disablePush}
                    disabled={busy}
                    className="py-2 px-3 rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-300 text-xs font-semibold hover:bg-zinc-700 disabled:opacity-50"
                  >
                    {busy ? "…" : "Turn Off"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={enablePush}
                  disabled={busy}
                  className="w-full flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-emerald-500/20 border border-emerald-500/35 text-emerald-300 text-xs font-bold hover:bg-emerald-500/25 disabled:opacity-50"
                >
                  <Bell className="h-3.5 w-3.5" />
                  {busy ? "Enabling…" : "Enable Notifications"}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
