"use client";

import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { IconCheck, IconPlus } from "@/components/ui/icons";
import { enablePush, getPushState, PUSH_TEXT, type PushState, localTimeToIso } from "@/lib/push";
import clsx from "@/lib/utils/clsx";

const FIRST_HOUR = 6;
const LAST_HOUR = 22;
const pad = (n: number) => String(n).padStart(2, "0");

/** Ure v mreži od 6:00 do 22:00: polne, po želji še :30 in/ali :15/:45. */
function gridTimes(halfHours: boolean, quarters: boolean) {
  const mins = [0, ...(quarters ? [15] : []), ...(halfHours ? [30] : []), ...(quarters ? [45] : [])];
  const out: string[] = [];
  for (let h = FIRST_HOUR; h <= LAST_HOUR; h++) {
    for (const m of mins) if (h < LAST_HOUR || m === 0) out.push(`${pad(h)}:${pad(m)}`);
  }
  return out;
}

/** Ali je ura `hhmm` na dan `date` še v prihodnosti. */
export const isFuture = (date: string, hhmm: string) =>
  new Date(localTimeToIso(date, hhmm)).getTime() > Date.now();

/**
 * Izbira ur opomnika za dan `date`: mreža polnih ur 6–22, s stikalom še pol
 * ure. Pretekle ure se ne prikažejo. Pod izbiro stanje obvestil na tej
 * napravi z gumbom za vklop.
 */
export default function ReminderTimes({
  date,
  value,
  onChange,
}: {
  date: string;
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const [half, setHalf] = useState(false);
  const [quarter, setQuarter] = useState(false);
  const [custom, setCustom] = useState("");
  const [push, setPush] = useState<PushState | null>(null);
  const [pushError, setPushError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => getPushState().then(setPush), 0);
    return () => clearTimeout(t);
  }, []);

  // Izbrane pol ure ostanejo vidne, tudi če stikalo izklopiš.
  const times = [...new Set([...gridTimes(half, quarter), ...value])]
    .sort()
    .filter((t) => isFuture(date, t));
  const toggle = (t: string) =>
    onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t].sort());

  // Točna ura: doda se med izbrane (in se pokaže v mreži).
  const customOk = /^\d{2}:\d{2}$/.test(custom) && isFuture(date, custom);
  const addCustom = () => {
    if (!customOk) return;
    if (!value.includes(custom)) onChange([...value, custom].sort());
    setCustom("");
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {(
          [
            ["Prikaži tudi pol ure", half, setHalf],
            ["Prikaži tudi 15 minut", quarter, setQuarter],
          ] as const
        ).map(([label, checked, set]) => (
          <label
            key={label}
            className="flex cursor-pointer items-center gap-2 text-xs text-gray-600 dark:text-gray-400"
          >
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => set(e.target.checked)}
              className="h-3.5 w-3.5 accent-blue-600"
            />
            {label}
          </label>
        ))}
      </div>
      {times.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Za danes ni več prostih ur (do 22:00).
        </p>
      ) : (
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
          {times.map((t) => {
            const on = value.includes(t);
            return (
              <button
                key={t}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(t)}
                className={clsx(
                  "inline-flex items-center justify-center gap-1 rounded-md border py-1.5 text-sm font-medium tabular-nums transition-colors",
                  on
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-gray-300 text-gray-700 hover:border-blue-500 dark:border-gray-700 dark:text-gray-200"
                )}
              >
                {on && <IconCheck className="h-3.5 w-3.5" />}
                {t.replace(/^0/, "")}
              </button>
            );
          })}
        </div>
      )}
      <div className="flex max-w-xs items-center gap-2">
        <Input
          type="time"
          value={custom}
          aria-label="Točna ura"
          title="Točna ura"
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addCustom();
            }
          }}
          className="min-w-0 flex-1"
        />
        <Button
          type="button"
          variant="secondary"
          className="flex-shrink-0"
          onClick={addCustom}
          disabled={!customOk}
        >
          <IconPlus />
          Ura
        </Button>
      </div>
      {push && push !== "vklopljeno" && (
        <div className="rounded-md bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          <p>{PUSH_TEXT[push]}</p>
          {push === "izklopljeno" && (
            <button
              type="button"
              className="mt-1 font-semibold underline"
              onClick={async () => {
                setPushError(null);
                try {
                  setPush(await enablePush());
                } catch (e) {
                  setPushError((e as Error).message);
                }
              }}
            >
              Vklopi obvestila na tej napravi
            </button>
          )}
          {pushError && <p className="mt-1 text-red-600">{pushError}</p>}
        </div>
      )}
    </div>
  );
}

/** Ure → ISO časi za `date` (samo prihodnje). */
export const timesToIso = (date: string, times: string[]) =>
  times.filter((t) => isFuture(date, t)).map((t) => localTimeToIso(date, t));
