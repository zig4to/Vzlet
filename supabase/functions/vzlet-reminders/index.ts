// Vzlet: pošlje zapadle opomnike (pisi_vzlet_reminders) kot web push.
//
// Kliče ga pg_cron vsako minuto (migracija 0013) ali aplikacija ob testu.
// Idempotentno: opomnike najprej "zasede" (sent_at = now() ... returning),
// zato dvojni klic ne pošlje dvakrat. Opomnika za že opravljeno opravilo ne
// pošlje. Javni VAPID ključ je spodaj (enak kot v src/lib/push.ts), zasebni
// je skrivnost VZLET_VAPID_PRIVATE_KEY.
//
// Deploy: Supabase MCP deploy_edge_function (verify_jwt: false) ali
// dashboard -> Edge Functions. Izvorna koda je tukaj samo kot zapis.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

let vapidError = "";
try {
  const pub =
    "BFhozdvUlKefE-4xg-UU0R4d8Rl15Hk9QGVHMMJQDUKuedwL0P7eiHDLWIIaasHP_HTfo9-vVjEeWHSkM2gkfOw";
  const priv = Deno.env.get("VZLET_VAPID_PRIVATE_KEY");
  if (!priv) vapidError = "VZLET_VAPID_PRIVATE_KEY ni nastavljen";
  else
    webpush.setVapidDetails(
      Deno.env.get("VZLET_VAPID_SUBJECT") ?? "mailto:noreply@vzlet.app",
      pub,
      priv
    );
} catch (e) {
  vapidError = `setVapidDetails: ${String(e)}`;
}

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
  });

type Reminder = {
  id: string;
  user_id: string;
  task_id: string | null;
  title: string;
};

Deno.serve(async () => {
  if (vapidError) {
    console.error(vapidError);
    return json({ ok: false, error: vapidError });
  }

  const now = new Date().toISOString();
  // Opomniki, starejši od 6 ur, se ne pošljejo več (npr. po izpadu), le zaprejo.
  const stale = Date.now() - 6 * 3600_000;

  const { data: due, error } = await db
    .from("pisi_vzlet_reminders")
    .update({ sent_at: now })
    .is("sent_at", null)
    .lte("remind_at", now)
    .select("id,user_id,task_id,title,remind_at");
  if (error) return json({ ok: false, error: error.message });
  if (!due?.length) return json({ ok: true, sent: 0 });

  const fresh = due.filter(
    (r) => new Date(r.remind_at).getTime() >= stale
  ) as Reminder[];

  const taskIds = fresh.map((r) => r.task_id).filter(Boolean) as string[];
  const doneIds = new Set<string>();
  if (taskIds.length) {
    const { data: tasks } = await db
      .from("pisi_vzlet_tasks")
      .select("id,done")
      .in("id", taskIds);
    for (const t of tasks ?? []) if (t.done) doneIds.add(t.id);
  }
  const toSend = fresh.filter((r) => !r.task_id || !doneIds.has(r.task_id));
  if (!toSend.length) return json({ ok: true, sent: 0 });

  const userIds = [...new Set(toSend.map((r) => r.user_id))];
  const { data: subs } = await db
    .from("pisi_vzlet_push_subscriptions")
    .select("endpoint,user_id,p256dh,auth")
    .in("user_id", userIds);

  let sent = 0;
  const dead = new Set<string>();
  await Promise.all(
    toSend.flatMap((r) =>
      (subs ?? [])
        .filter((s) => s.user_id === r.user_id)
        .map(async (s) => {
          try {
            await webpush.sendNotification(
              { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
              JSON.stringify({
                title: r.task_id ? "Vzlet: opomnik" : "Vzlet: test",
                body: r.title,
                url: "/",
                tag: r.task_id ? `task:${r.task_id}` : `test:${r.id}`,
              }),
              { TTL: 3600, urgency: "high" }
            );
            sent++;
          } catch (e) {
            const code = (e as { statusCode?: number }).statusCode;
            if (code === 404 || code === 410) dead.add(s.endpoint);
            else console.error("push ni uspel", code, String(e));
          }
        })
    )
  );

  if (dead.size)
    await db
      .from("pisi_vzlet_push_subscriptions")
      .delete()
      .in("endpoint", [...dead]);

  return json({ ok: true, sent, removed: dead.size });
});
