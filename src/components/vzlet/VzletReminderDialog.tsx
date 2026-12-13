"use client";

import { useEffect, useState, useTransition } from "react";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import ReminderTimes, { defaultTimes, timesToIso } from "@/components/vzlet/ReminderTimes";
import {
  addVzletRemindersAction,
  clearVzletRemindersAction,
  getVzletRemindersAction,
} from "@/actions/vzlet";
import { localDateStr } from "@/lib/vzlet/score";

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("sl-SI", { hour: "numeric", minute: "2-digit" });

/** Opomnik za obstoječe opravilo (meni "Dodaj opomnik"). */
export default function VzletReminderDialog({
  task,
  onClose,
  onSaved,
}: {
  task: { id: string; title: string; for_date: string } | null;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const today = localDateStr(new Date());
  // Pretekla (prenesena) opravila: opomnik za danes.
  const date = task && task.for_date > today ? task.for_date : today;
  const [times, setTimes] = useState<string[]>([]);
  const [existing, setExisting] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!task) return;
    /* eslint-disable react-hooks/set-state-in-effect */
    setTimes(defaultTimes(date));
    setExisting([]);
    setError(null);
    /* eslint-enable react-hooks/set-state-in-effect */
    getVzletRemindersAction(task.id).then(setExisting);
  }, [task, date]);

  const save = () => {
    if (!task) return;
    const iso = timesToIso(date, times).filter((t) => !existing.includes(t));
    if (!iso.length) {
      setError("Izberi vsaj eno uro, ki še ni nastavljena.");
      return;
    }
    startTransition(async () => {
      const res = await addVzletRemindersAction(task.id, iso);
      if (res.error) return setError(res.error);
      onSaved(`Opomnik nastavljen (${iso.map(fmtTime).join(", ")}).`);
      onClose();
    });
  };

  return (
    <Modal open={task != null} onClose={onClose} title="Dodaj opomnik">
      <div className="space-y-4">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Kdaj {date === today ? "danes" : "jutri"} te spomnim na „{task?.title}“?
        </p>
        {existing.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
            <span>Že nastavljeno: {existing.map(fmtTime).join(", ")}</span>
            <button
              type="button"
              className="text-red-600 underline dark:text-red-400"
              onClick={() =>
                task &&
                startTransition(async () => {
                  await clearVzletRemindersAction(task.id);
                  setExisting([]);
                })
              }
            >
              Odstrani
            </button>
          </div>
        )}
        <ReminderTimes date={date} value={times} onChange={setTimes} />
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Prekliči
          </Button>
          <Button type="button" onClick={save} disabled={pending}>
            {pending ? "Shranjujem …" : "Shrani"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
