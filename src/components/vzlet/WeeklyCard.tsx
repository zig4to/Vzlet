"use client";

import Menu, { MenuItem } from "@/components/ui/Menu";
import { IconCheck } from "@/components/ui/icons";
import type { VzletWeekly } from "@/lib/types/database.types";
import { daysBetween, WEEKLY_DONE_POINTS } from "@/lib/vzlet/score";
import clsx from "@/lib/utils/clsx";

/** "še 1 dan / 2 dneva / 3 dnevi / 5 dni", na dan roka "zadnji dan". */
export function daysLeftLabel(n: number): string {
  if (n <= 0) return "zadnji dan";
  const mod = n % 100;
  const word =
    mod === 1 ? "dan" : mod === 2 ? "dneva" : mod === 3 || mod === 4 ? "dnevi" : "dni";
  return `še ${n} ${word}`;
}

/** Tedenska naloga: kljukica, naslov, odštevanje dni do roka. */
export default function WeeklyCard({
  item,
  todayStr,
  onToggle,
  onToBacklog,
  onDelete,
}: {
  item: VzletWeekly;
  todayStr: string;
  onToggle: () => void;
  onToBacklog: () => void;
  onDelete: () => void;
}) {
  const done = item.status === "done";
  const left = daysBetween(todayStr, item.due_date);

  return (
    <li className="flex items-center gap-3 rounded-xl border border-violet-200 bg-violet-50/60 px-4 py-3.5 dark:border-violet-900/60 dark:bg-violet-950/20">
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={done ? "Označi kot nedokončano" : "Označi kot opravljeno"}
        onClick={onToggle}
        className={clsx(
          "flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md border-2 transition-colors",
          done
            ? "border-violet-600 bg-violet-600 text-white"
            : "border-gray-300 text-transparent hover:border-violet-500 dark:border-gray-600"
        )}
      >
        <IconCheck className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={onToggle}
        className={clsx(
          "min-w-0 flex-1 text-left text-lg sm:text-xl",
          done
            ? "text-gray-400 line-through dark:text-gray-500"
            : "text-gray-900 dark:text-gray-100"
        )}
      >
        {item.title}
      </button>
      <span
        title={`Rok: ${item.due_date.split("-").reverse().map(Number).join(". ")}`}
        className={clsx(
          "flex-shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold",
          done
            ? "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300"
            : left <= 1
              ? "bg-amber-200 text-amber-800 dark:bg-amber-900 dark:text-amber-200"
              : "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300"
        )}
      >
        {done ? `+${WEEKLY_DONE_POINTS} točk` : daysLeftLabel(left)}
      </span>
      {!done && (
        <Menu>
          {(close) => (
            <>
              <MenuItem
                onClick={() => {
                  close();
                  onToBacklog();
                }}
              >
                Vrni na seznam
              </MenuItem>
              <MenuItem
                danger
                onClick={() => {
                  close();
                  if (confirm(`Izbrišem tedensko nalogo „${item.title}“?`)) onDelete();
                }}
              >
                Izbriši
              </MenuItem>
            </>
          )}
        </Menu>
      )}
    </li>
  );
}
