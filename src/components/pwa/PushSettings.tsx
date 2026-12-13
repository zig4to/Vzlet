"use client";

import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import { disablePush, enablePush, getPushState, PUSH_TEXT, type PushState } from "@/lib/push";
import { sendTestPushAction } from "@/actions/vzlet";

/** Nastavitve → obvestila na tej napravi (vklop, test, izklop). */
export default function PushSettings() {
  const [push, setPush] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const t = setTimeout(() => getPushState().then(setPush), 0);
    return () => clearTimeout(t);
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
      <p className="text-sm font-medium text-gray-900 dark:text-gray-100">Obvestila</p>
      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
        {push ? PUSH_TEXT[push] : "…"} Opomnike nastaviš ob cilju za jutri ali v meniju opravila.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {push === "izklopljeno" && (
          <Button disabled={busy} onClick={() => run(async () => setPush(await enablePush()))}>
            Vklopi na tej napravi
          </Button>
        )}
        {push === "vklopljeno" && (
          <>
            <Button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const r = await sendTestPushAction();
                  setMsg({ ok: r.ok, text: r.message });
                })
              }
            >
              Pošlji test
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => run(async () => setPush(await disablePush()))}
            >
              Izklopi
            </Button>
          </>
        )}
      </div>
      {msg && (
        <p className={msg.ok ? "mt-2 text-xs text-green-600 dark:text-green-400" : "mt-2 text-xs text-red-600 dark:text-red-400"}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
