"use client";

import { createClient } from "@/lib/supabase/client";

// Javni VAPID ključ (sme biti v kodi; isti je v Edge Function `vzlet-reminders`).
// Zasebni par je skrivnost VZLET_VAPID_PRIVATE_KEY v Supabase → Edge Functions.
export const VAPID_PUBLIC_KEY =
  "BFhozdvUlKefE-4xg-UU0R4d8Rl15Hk9QGVHMMJQDUKuedwL0P7eiHDLWIIaasHP_HTfo9-vVjEeWHSkM2gkfOw";

export type PushState = "nepodprto" | "izklopljeno" | "vklopljeno" | "blokirano";

function b64ToBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function pushSupported() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

async function registration() {
  return (
    (await navigator.serviceWorker.getRegistration()) ??
    (await navigator.serviceWorker.register("/sw.js"))
  );
}

export async function getPushState(): Promise<PushState> {
  if (!pushSupported()) return "nepodprto";
  if (Notification.permission === "denied") return "blokirano";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "vklopljeno" : "izklopljeno";
}

/** Vpraša za dovoljenje, naroči napravo in shrani naročnino. Kliči ob kliku. */
export async function enablePush(): Promise<PushState> {
  if (!pushSupported()) return "nepodprto";
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "blokirano" : "izklopljeno";
  const reg = await registration();
  await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: b64ToBytes(VAPID_PUBLIC_KEY),
    }));
  const j = sub.toJSON();
  const { error } = await createClient()
    .from("pisi_vzlet_push_subscriptions")
    .upsert({
      endpoint: sub.endpoint,
      p256dh: j.keys!.p256dh,
      auth: j.keys!.auth,
      user_agent: navigator.userAgent.slice(0, 200),
    });
  if (error) throw error;
  return "vklopljeno";
}

export async function disablePush(): Promise<PushState> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await createClient()
      .from("pisi_vzlet_push_subscriptions")
      .delete()
      .eq("endpoint", sub.endpoint);
    await sub.unsubscribe();
  }
  return "izklopljeno";
}

export const PUSH_TEXT: Record<PushState, string> = {
  nepodprto:
    "Ta brskalnik ne podpira obvestil. Na iPhonu najprej dodaj Vzlet na začetni zaslon in ga odpri od tam.",
  izklopljeno: "Na tej napravi obvestila niso vklopljena.",
  vklopljeno: "Ta naprava prejema obvestila.",
  blokirano: "Obvestila so blokirana. Dovoli jih v nastavitvah strani v brskalniku.",
};

/** "HH:MM" na dan `date` (YYYY-MM-DD) v lokalnem času → ISO (UTC). */
export function localTimeToIso(date: string, hhmm: string) {
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = hhmm.split(":").map(Number);
  return new Date(y, m - 1, d, h, min).toISOString();
}
