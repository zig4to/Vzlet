"use client";

import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { IconPlus } from "@/components/ui/icons";
import { enablePush, getPushState, PUSH_TEXT, type PushState, localTimeToIso } from "@/lib/push";
import clsx from "@/lib/utils/clsx";

export const PRESET_TIMES = ["06:00", "12:00", "16:00"];

/** Ali je ura `hhmm` na dan `date` še v prihodnosti. */
export const isFuture = (date: string, hhmm: string) =>
  new Date(localTimeToIso(date, hhmm)).getTime() > Date.now();

/** Privzeto izbrane ure: prednastavljene, ki še niso mimo. */
export const defaultTimes = (date: string) =>
  PRESET_TIMES.filter((t) => isFuture(date, t));

/**
 * Izbira ur opomnika za dan `date`: prednastavljene 6:00, 12:00, 16:00 +
 * poljubne ure. Pretekle ure so onemogočene. Pod izbiro stanje obvestil na
 * tej napravi z gumbom za vklop.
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
  const [custom, setCustom] = useState("");
  const [push, setPush] = useState<PushState | null>(null);
  const [pushError, setPushError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => getPushState().then(setPush), 0);
    return () => clearTimeout(t);
  }, []);

  const times = [...new Set([...PRESET_TIMES, ...value])].sort();
  const toggle = (t: string) =>
    onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t].sort());

  const addCustom = () => {
    if (!/^\d{2}:\d{2}$/.test(custom) || !isFuture(date, custom)) return;
    if (!value.includes(custom)) onChange([...value, custom].sort());
    setCustom("");
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {times.map((t) => {
          const past = !isFuture(date, t);
          const on = value.includes(t) && !past;
          return (
            <button
              key={t}
              type="button"
              disabled={past}
              aria-pressed={on}
              onClick={() => toggle(t)}
              className={clsx(
                "rounded-full border px-3 py-1 text-sm font-medium tabular-nums transition-colors",
                on
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-gray-300 text-gray-700 hover:border-blue-500 dark:border-gray-700 dark:text-gray-200",
                past && "cursor-not-allowed opacity-40"
              )}
            >
              {t.replace(/^0/, "")}
            </button>
          );
        })}
      </div>
      <div className="flex max-w-xs gap-2">
        <Input
          type="time"
          value={custom}
          aria-label="Poljubna ura"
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
          disabled={!custom || !isFuture(date, custom)}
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
