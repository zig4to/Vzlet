"use client";

import { useEffect, useState, useTransition } from "react";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { IconPlus, IconTrash } from "@/components/ui/icons";
import type { VzletTask } from "@/lib/types/database.types";
import clsx from "@/lib/utils/clsx";
import ReminderTimes, { timesToIso } from "@/components/vzlet/ReminderTimes";
import { enablePush, getPushState } from "@/lib/push";

// Polje za težavnost ob vnosu je začasno skrito; oceno še vedno nastaviš v
// meniju opravila ("Oceni težavnost"). Za ponovni prikaz nastavi na true.
const SHOW_DIFFICULTY = false;

type VzletPlanDialogProps = {
  open: boolean;
  onClose: () => void;
  mode: "today" | "tomorrow";
  /** Dan, za katerega se dodaja (YYYY-MM-DD) — za ure opomnikov. */
  forDate: string;
  tasks: VzletTask[];
  onAdd: (
    title: string,
    difficulty: number | null,
    reminders: string[]
  ) => Promise<{ error?: string }>;
  onDelete: (id: string) => void;
};

export default function VzletPlanDialog({
  open,
  onClose,
  mode,
  forDate,
  tasks,
  onAdd,
  onDelete,
}: VzletPlanDialogProps) {
  const [value, setValue] = useState("");
  // Neobvezna ročna ocena težavnosti (1–10) — samo za načrt za jutri, ker so
  // dodatne naloge vedno vredne 1 točko.
  const [difficulty, setDifficulty] = useState("");
  const [remind, setRemind] = useState(false);
  const [times, setTimes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    /* eslint-disable react-hooks/set-state-in-effect */
    setValue("");
    setDifficulty("");
    setRemind(false);
    setError(null);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [open]);

  const title = mode === "tomorrow" ? "Načrt za jutri" : "Dodatna naloga";
  const count = tasks.length;

  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed) {
      setError("Opravilo ne sme biti prazno.");
      return;
    }
    const rawDifficulty = mode === "tomorrow" ? difficulty.trim() : "";
    const n = rawDifficulty === "" ? null : Number(rawDifficulty);
    if (n != null && (!Number.isInteger(n) || n < 1 || n > 10)) {
      setError("Težavnost mora biti celo število med 1 in 10.");
      return;
    }
    const reminders = remind ? timesToIso(forDate, times) : [];
    if (remind && !reminders.length) {
      setError("Izberi vsaj eno uro opomnika.");
      return;
    }
    startTransition(async () => {
      const res = await onAdd(trimmed, n, reminders);
      if (res?.error) {
        setError(res.error);
        return;
      }
      setValue("");
      setDifficulty("");
      setRemind(false);
      setError(null);
    });
  };

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="space-y-4">
        {mode === "tomorrow" && (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Pripravi nekaj najpomembnejših stvari za jutri. Manj je več.
          </p>
        )}

        {count > 0 && (
          <ul className="space-y-1">
            {tasks.map((t) => (
              <li
                key={t.id}
                className="group flex items-center gap-2 rounded-md border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
              >
                <span
                  className={clsx(
                    "min-w-0 flex-1 truncate",
                    t.done
                      ? "text-gray-400 line-through dark:text-gray-500"
                      : "text-gray-800 dark:text-gray-200"
                  )}
                >
                  {t.title}
                </span>
                <button
                  type="button"
                  onClick={() => onDelete(t.id)}
                  aria-label="Izbriši opravilo"
                  className="flex-shrink-0 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-red-600 dark:hover:bg-gray-800 dark:hover:text-red-400"
                >
                  <IconTrash />
                </button>
              </li>
            ))}
          </ul>
        )}

        {count >= 5 ? (
          <p className="text-sm text-amber-600 dark:text-amber-400">
            {mode === "tomorrow"
              ? "Pet ali več za en dan — kar ne narediš danes, te čaka jutri."
              : "Dodatne naloge niso del dnevnega cilja, vendar dodajo po eno točko na nalogo."}
          </p>
        ) : count >= 3 ? (
          <p className="text-sm text-amber-600 dark:text-amber-400">
            Fokusiraj se na najpomembnejše.
          </p>
        ) : null}

        <form
          id="vzlet-plan-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="space-y-2"
        >
        <div
          // Na telefonu je vnos besedila v svoji vrstici, pod njim težavnost;
          // od `sm` naprej oboje v eni vrstici. Gumb Dodaj je spodaj desno.
          className={clsx(
            "flex gap-2",
            mode === "tomorrow" && "flex-wrap sm:flex-nowrap"
          )}
        >
          <Input
            autoFocus
            value={value}
            placeholder="Kaj želiš narediti?"
            onChange={(e) => setValue(e.target.value)}
            className={clsx(mode === "tomorrow" && "basis-full sm:basis-auto")}
          />
          {SHOW_DIFFICULTY && mode === "tomorrow" && (
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={10}
              step={1}
              value={difficulty}
              placeholder="Težavnost 1–10"
              title="Težavnost (neobvezno, 1–10)"
              aria-label="Težavnost (neobvezno, 1–10)"
              onChange={(e) => setDifficulty(e.target.value)}
              className="min-w-0 flex-1 sm:w-36 sm:flex-none"
            />
          )}
        </div>
          {mode === "tomorrow" && (
            <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
              <input
                type="checkbox"
                checked={remind}
                onChange={(e) => {
                  const on = e.target.checked;
                  setRemind(on);
                  if (!on) return;
                  setTimes([]);
                  // Ob kliku (uporabnikova gesta) takoj vprašaj za dovoljenje.
                  getPushState().then((st) => {
                    if (st === "izklopljeno") enablePush().catch(() => {});
                  });
                }}
                className="h-4 w-4 accent-blue-600"
              />
              Dodaj opomnik
            </label>
          )}
          {mode === "tomorrow" && remind && (
            <ReminderTimes date={forDate} value={times} onChange={setTimes} />
          )}
        </form>
        {error && (
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Zapri
          </Button>
          {/* zunaj <form>, a povezan z njim prek form= (Enter v polju še vedno doda) */}
          <Button type="submit" form="vzlet-plan-form" disabled={pending}>
            <IconPlus />
            {pending ? "Dodajam …" : "Dodaj"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
