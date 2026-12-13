"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import clsx from "@/lib/utils/clsx";
import type {
  VzletBacklogItem,
  VzletDay,
  VzletRoutine,
  VzletTask,
  VzletWeekly,
} from "@/lib/types/database.types";
import {
  addBacklogAction,
  addRoutineAction,
  addVzletTaskAction,
  deleteBacklogAction,
  deleteRoutineAction,
  deleteVzletTaskAction,
  moveBacklogToDayAction,
  moveTaskToBacklogAction,
  moveTaskToTomorrowAction,
  renameVzletTaskAction,
  setVzletTaskDifficultyAction,
  settleVzletAction,
  syncTodayPointsAction,
  toggleVzletTaskAction,
  moveBacklogToWeeklyAction,
  toggleWeeklyAction,
  weeklyToBacklogAction,
  deleteWeeklyAction,
} from "@/actions/vzlet";
import WeeklyCard from "@/components/vzlet/WeeklyCard";
import { celebrationMessage, pluralOpravki } from "@/lib/vzlet/messages";
import {
  currentStreak,
  effectiveTaskPoints,
  isLaterTask,
  potentialToday,
  WEEKLY_DONE_POINTS,
} from "@/lib/vzlet/score";
import Button from "@/components/ui/Button";
import Menu, { MenuItem } from "@/components/ui/Menu";
import PromptDialog from "@/components/ui/PromptDialog";
import {
  IconCheck,
  IconChevronDown,
  IconFlame,
  IconList,
  IconPlus,
  IconRocket,
} from "@/components/ui/icons";
import Fireworks from "@/components/vzlet/Fireworks";
import Crash from "@/components/vzlet/Crash";
import VzletPlanDialog from "@/components/vzlet/VzletPlanDialog";
import VzletBacklogDialog from "@/components/vzlet/VzletBacklogDialog";
import VzletRoutineDialog from "@/components/vzlet/VzletRoutineDialog";
import VzletReminderDialog from "@/components/vzlet/VzletReminderDialog";

function localDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Barva značka glede na težavnost: zelena=lahko, rumena=srednje, rdeča=težko. */
function difficultyBadgeClass(value: number): string {
  if (value <= 3) {
    return "bg-green-200 text-green-800 dark:bg-green-900 dark:text-green-200";
  }
  if (value <= 6) {
    return "bg-amber-200 text-amber-800 dark:bg-amber-900 dark:text-amber-200";
  }
  return "bg-red-200 text-red-800 dark:bg-red-900 dark:text-red-200";
}

/**
 * Vsota efektivnih točk opravil — kasneje (isti dan) dodana opravila štejejo
 * kot 1 (spodbuda za načrtovanje vnaprej), sicer po oceni težavnosti.
 */
function difficultySum(tasks: VzletTask[]): number {
  return tasks.reduce(
    (sum, t) =>
      sum +
      effectiveTaskPoints(t, localDateStr(new Date(t.created_at))),
    0
  );
}

/**
 * Kartica opravila — skupna za današnji seznam (z možnostjo odkljukanja) in
 * jutrišnjo "Misijo" (brez kljukice, dokler dan ne pride na vrsto).
 */
function TaskCard({
  task,
  showCheckbox,
  onToggle,
  onRename,
  onRate,
  onDelete,
  onMoveToBacklog,
  onMoveToTomorrow,
  onRemind,
}: {
  task: VzletTask;
  showCheckbox: boolean;
  onToggle?: () => void;
  onRename: () => void;
  onRemind: () => void;
  onRate: () => void;
  onDelete: () => void;
  onMoveToBacklog: () => void;
  /** Samo za današnja opravila — jutrišnja so že na jutri. */
  onMoveToTomorrow?: () => void;
}) {
  // Dodatne (isti dan dodane) naloge so vedno vredne 1 bonus točko — zanje
  // ocena težavnosti ni relevantna, zato se "Oceni težavnost" ne ponudi.
  const isLater = isLaterTask(task, localDateStr(new Date(task.created_at)));

  return (
    <li
      className={clsx(
        "group flex items-center gap-3 rounded-xl border px-4 py-3.5",
        task.is_penalty
          ? "border-amber-300 bg-amber-50 dark:border-amber-800/60 dark:bg-amber-950/30"
          : "border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900"
      )}
    >
      {showCheckbox && (
        <button
          type="button"
          role="checkbox"
          aria-checked={task.done}
          aria-label={
            task.done ? "Označi kot nedokončano" : "Označi kot opravljeno"
          }
          onClick={onToggle}
          className={clsx(
            "flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md border-2 transition-colors",
            task.done
              ? "border-blue-600 bg-blue-600 text-white"
              : "border-gray-300 text-transparent hover:border-blue-500 dark:border-gray-600"
          )}
        >
          <IconCheck className="h-4 w-4" />
        </button>
      )}
      {showCheckbox ? (
        <button
          type="button"
          onClick={onToggle}
          className={clsx(
            "min-w-0 flex-1 text-left text-lg sm:text-xl",
            task.done
              ? "text-gray-400 line-through dark:text-gray-500"
              : "text-gray-900 dark:text-gray-100"
          )}
        >
          {task.title}
        </button>
      ) : (
        <span className="min-w-0 flex-1 text-left text-lg text-gray-900 dark:text-gray-100 sm:text-xl">
          {task.title}
        </span>
      )}
      {task.is_penalty && (
        <span className="flex-shrink-0 rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:bg-amber-900 dark:text-amber-200">
          kazen
        </span>
      )}
      {task.difficulty != null && (
        <span
          title="Ocena težavnosti"
          className={clsx(
            "flex-shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold",
            difficultyBadgeClass(task.difficulty)
          )}
        >
          {task.difficulty}/10
        </span>
      )}
      {isLater && (
        <span
          title="Dodatna naloga — bonus točka"
          className="flex-shrink-0 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300"
        >
          1 točka
        </span>
      )}
      <Menu>
        {(close) => (
          <>
            <MenuItem
              onClick={() => {
                close();
                onRename();
              }}
            >
              Preimenuj
            </MenuItem>
            {!task.done && (
              <MenuItem
                onClick={() => {
                  close();
                  onRemind();
                }}
              >
                Dodaj opomnik
              </MenuItem>
            )}
            {!isLater && (
              <MenuItem
                onClick={() => {
                  close();
                  onRate();
                }}
              >
                {task.difficulty == null
                  ? "Oceni težavnost"
                  : "Spremeni oceno"}
              </MenuItem>
            )}
            {!task.done && !task.is_penalty && task.routine_id == null && (
              <MenuItem
                onClick={() => {
                  close();
                  onMoveToBacklog();
                }}
              >
                Vrni na seznam
              </MenuItem>
            )}
            {onMoveToTomorrow && !task.done && task.routine_id == null && (
              <MenuItem
                onClick={() => {
                  close();
                  if (
                    confirm(
                      task.is_penalty
                        ? `Prestavim kazensko nalogo „${task.title}“ na jutri? Za jutri dobiš še dve kazenski nalogi.`
                        : `Prestavim „${task.title}“ na jutri? Za jutri dobiš kazensko nalogo.`
                    )
                  )
                    onMoveToTomorrow();
                }}
              >
                Prestavi na jutri
              </MenuItem>
            )}
            <MenuItem
              danger
              onClick={() => {
                close();
                if (confirm(`Izbrišem opravilo „${task.title}“?`)) onDelete();
              }}
            >
              Izbriši
            </MenuItem>
          </>
        )}
      </Menu>
    </li>
  );
}

export default function VzletBoard({
  tasks: initialTasks,
  days,
  backlog: initialBacklog,
  routines: initialRoutines,
  weekly: initialWeekly,
}: {
  tasks: VzletTask[];
  days: VzletDay[];
  backlog: VzletBacklogItem[];
  routines: VzletRoutine[];
  weekly: VzletWeekly[];
}) {
  const [weekly, setWeekly] = useState<VzletWeekly[]>(initialWeekly);
  const [tasks, setTasks] = useState<VzletTask[]>(initialTasks);
  const [backlog, setBacklog] = useState<VzletBacklogItem[]>(initialBacklog);
  const [routines, setRoutines] = useState<VzletRoutine[]>(initialRoutines);
  const [dialog, setDialog] = useState<
    "today" | "tomorrow" | "backlog" | "backlogAdd" | "routineAdd" | null
  >(null);
  const [rename, setRename] = useState<{ id: string; value: string } | null>(
    null
  );
  const [rateDifficulty, setRateDifficulty] = useState<{
    id: string;
    value: string;
  } | null>(null);
  const [tomorrowOpen, setTomorrowOpen] = useState(true);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [remindTask, setRemindTask] = useState<VzletTask | null>(null);
  const [burst, setBurst] = useState<{ id: number; big: boolean } | null>(null);
  const [crash, setCrash] = useState<number | null>(null);
  const [, startTransition] = useTransition();
  const settledRef = useRef(false);
  const burstSeq = useRef(0);
  const toastSeq = useRef(0);

  // Motivacijski popup se sam skrije po 2,5 s.
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTasks(initialTasks);
  }, [initialTasks]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBacklog(initialBacklog);
  }, [initialBacklog]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWeekly(initialWeekly);
  }, [initialWeekly]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRoutines(initialRoutines);
  }, [initialRoutines]);

  const now = new Date();
  const todayStr = localDateStr(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = localDateStr(tomorrow);
  // Potekle rutine (rok pred današnjim lokalnim datumom) skrijemo.
  const activeRoutines = routines.filter((r) => r.valid_until >= todayStr);
  // Odprte tedenske naloge + danes opravljene (po lokalnem datumu).
  const visibleWeekly = weekly.filter(
    (w) => w.status === "open" || (w.status === "done" && w.done_on === todayStr)
  );

  const toggleWeekly = (w: VzletWeekly) => {
    const next = w.status !== "done";
    setWeekly((prev) =>
      prev.map((x) =>
        x.id === w.id
          ? { ...x, status: next ? "done" : "open", done_on: next ? todayStr : null }
          : x
      )
    );
    startTransition(async () => {
      const res = await toggleWeeklyAction(w.id, next, todayStr);
      if (res.error) setToast({ id: ++toastSeq.current, text: res.error });
    });
    if (next) {
      setToast({ id: ++toastSeq.current, text: `Tedenska naloga opravljena! +${WEEKLY_DONE_POINTS} točk` });
      setBurst({ id: ++burstSeq.current, big: false });
    }
  };

  // Zaključi pretekle dneve (točke + kazni) in prenesi neopravljena na danes —
  // enkrat na prikaz.
  useEffect(() => {
    if (settledRef.current) return;
    settledRef.current = true;
    startTransition(async () => {
      const res = await settleVzletAction(todayStr);
      if (res.missedDays > 0) setCrash(res.missedDays);
    });
  }, [todayStr, startTransition]);

  const todayTasks = tasks
    .filter((t) => t.for_date === todayStr || (!t.done && t.for_date < todayStr))
    .sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;
      if (a.done && b.done)
        return (b.done_at ?? "").localeCompare(a.done_at ?? "");
      return a.position - b.position;
    });

  // Podpis "danes" stanja (id:opravljeno:težavnost) — spremeni se ob vsakem
  // odkljukanju/dodajanju/brisanju/oceni, ne pa ob vsakem re-renderju z isto
  // vsebino (v nasprotju s primerjavo referenc `tasks`/`todayTasks`).
  const todaySignature = todayTasks
    .map((t) => `${t.id}:${t.done ? 1 : 0}:${t.difficulty ?? "-"}`)
    .sort()
    .join("|");

  // Sprotna sinhronizacija današnjih točk v pisi_vzlet_days — takoj vidno na
  // strani "Napredek" in v "Tabli", brez čakanja na jutrišnjo poravnavo.
  useEffect(() => {
    startTransition(() => {
      syncTodayPointsAction(todayStr);
    });
  }, [todayStr, todaySignature, startTransition]);

  // Naloge, dodane isti dan (za razliko od tistih, ki so bile za danes
  // načrtovane že prej), gredo pod ločen naslov "Dodatne naloge" — in so
  // pri točkovanju vredne točno 1 bonus točko (glej `effectiveTaskPoints`).
  const earlierTodayTasks = todayTasks.filter(
    (t) => !isLaterTask(t, localDateStr(new Date(t.created_at)))
  );
  const laterTodayTasks = todayTasks.filter((t) =>
    isLaterTask(t, localDateStr(new Date(t.created_at)))
  );

  const tomorrowTasks = tasks
    .filter((t) => t.for_date === tomorrowStr)
    .sort((a, b) => a.position - b.position);

  const totalToday = todayTasks.length;
  const doneToday = todayTasks.filter((t) => t.done).length;
  const remaining = totalToday - doneToday;
  const allDoneToday = totalToday > 0 && remaining === 0;
  // Dnevni cilj = vsa vnaprej načrtovana ("Današnje naloge") opravila
  // opravljena — dodatne (bonus) naloge na to ne vplivajo.
  const coreAllDone =
    earlierTodayTasks.length > 0 && earlierTodayTasks.every((t) => t.done);
  const doneCore = earlierTodayTasks.filter((t) => t.done).length;
  const remainingCore = earlierTodayTasks.length - doneCore;
  // `days` lahko že vsebuje živo sinhronizirano vrstico za danes (glej
  // syncTodayPointsAction) — izключimo jo, da se `coreAllDone` ne prišteje
  // dvakrat (enkrat iz baze, enkrat živo).
  const pastDays = days.filter((d) => d.day < todayStr);
  const streakNow = currentStreak(pastDays) + (coreAllDone ? 1 : 0);
  const potentialPoints = potentialToday(totalToday, difficultySum(todayTasks));

  const toggle = (task: VzletTask) => {
    const next = !task.done;
    setTasks((prev) =>
      prev.map((t) =>
        t.id === task.id
          ? {
              ...t,
              done: next,
              done_at: next ? new Date().toISOString() : null,
            }
          : t
      )
    );
    startTransition(() => toggleVzletTaskAction(task.id, next));

    if (next) {
      const newRemaining = Math.max(0, remaining - 1);
      setToast({
        id: ++toastSeq.current,
        text: celebrationMessage(newRemaining),
      });
      setBurst({ id: ++burstSeq.current, big: newRemaining === 0 });
    } else {
      setToast(null);
    }
  };

  const handleDelete = (id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    startTransition(() => deleteVzletTaskAction(id));
  };

  // Splošni seznam se osveži prek revalidatePath (nov backlog id dobi strežnik).
  const handleMoveToBacklog = (id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    startTransition(async () => {
      await moveTaskToBacklogAction(id);
    });
  };

  // Kazenska naloga za jutri pride s strežnika prek revalidatePath.
  const handleMoveToTomorrow = (id: string) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, for_date: tomorrowStr } : t))
    );
    startTransition(async () => {
      await moveTaskToTomorrowAction(id, tomorrowStr);
    });
  };

  // Sporočilo o dnevnem cilju gleda IZKLJUČNO na "Današnje naloge" (vnaprej
  // načrtovane) — nedokončane dodatne (bonus) naloge nanj ne vplivajo.
  const progressLine =
    totalToday === 0
      ? "Načrtuj svoj dan."
      : coreAllDone
        ? "Dan zaključen 🎉"
        : remainingCore > 0
          ? `Še ${remainingCore} ${pluralOpravki(remainingCore)} za danes`
          : "Nič ni bilo načrtovano vnaprej za danes.";

  // Dodatne naloge (če obstajajo) se vedno prikažejo nad "Današnje naloge" —
  // takoj ko je dodana ena sama, ne šele ko je dnevni cilj dosežen.
  const todaySection = earlierTodayTasks.length > 0 && (
    <div key="today-section" className="flex min-h-0 flex-1 flex-col gap-2">
      <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
        Današnje naloge
      </h2>
      <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto">
        {earlierTodayTasks.map((task) => (
          <TaskCard
            key={task.id}
            task={task}
            showCheckbox
            onToggle={() => toggle(task)}
            onRename={() => setRename({ id: task.id, value: task.title })}
            onRate={() =>
              setRateDifficulty({
                id: task.id,
                value: task.difficulty != null ? String(task.difficulty) : "",
              })
            }
            onDelete={() => handleDelete(task.id)}
            onMoveToBacklog={() => handleMoveToBacklog(task.id)}
            onMoveToTomorrow={() => handleMoveToTomorrow(task.id)}
            onRemind={() => setRemindTask(task)}
          />
        ))}
      </ul>
    </div>
  );

  const laterSection = laterTodayTasks.length > 0 && (
    <div
      key="later-section"
      className="flex flex-shrink-0 flex-col gap-2 border-b border-gray-200 pb-4 dark:border-gray-800"
    >
      <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
        Dodatne naloge
      </h2>
      <ul className="space-y-2">
        {laterTodayTasks.map((task) => (
          <TaskCard
            key={task.id}
            task={task}
            showCheckbox
            onToggle={() => toggle(task)}
            onRename={() => setRename({ id: task.id, value: task.title })}
            onRate={() =>
              setRateDifficulty({
                id: task.id,
                value: task.difficulty != null ? String(task.difficulty) : "",
              })
            }
            onDelete={() => handleDelete(task.id)}
            onMoveToBacklog={() => handleMoveToBacklog(task.id)}
            onMoveToTomorrow={() => handleMoveToTomorrow(task.id)}
            onRemind={() => setRemindTask(task)}
          />
        ))}
      </ul>
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 px-4 pb-6 pt-3 sm:px-6">
        {/* glava — poravnana na vrh (gumb menija je nad zavihki, ne nad vsebino) */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <IconRocket className="h-6 w-6 text-blue-600 dark:text-blue-400" />
            <h1 className="text-xl font-semibold text-gray-900 dark:text-gray-100">
              Vzlet
            </h1>
          </div>
          {/* 50/50, čez celotno širino vsebine */}
          <div className="grid flex-shrink-0 grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => setDialog("today")}>
              <IconPlus />
              Dodatna naloga
            </Button>
            <Button onClick={() => setDialog("tomorrow")}>
              <IconPlus />
              Cilji za jutri
            </Button>
          </div>
          {/* seznam čez preostanek vrstice, desno ob njem gumb za dodajanje */}
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => setDialog("backlog")}
              className="flex-1"
            >
              <IconList />
              Seznam opravil
              {backlog.length + activeRoutines.length > 0 && (
                <span className="text-gray-400 dark:text-gray-500">
                  ({backlog.length + activeRoutines.length})
                </span>
              )}
            </Button>
            <Button
              variant="secondary"
              aria-label="Dodaj na splošni seznam"
              title="Dodaj na splošni seznam"
              onClick={() => setDialog("backlogAdd")}
              className="flex-shrink-0"
            >
              <IconPlus />
            </Button>
          </div>
        </div>

        {/* napredek */}
        <div>
          <p
            className={clsx(
              "text-lg font-medium",
              coreAllDone
                ? "text-green-600 dark:text-green-400"
                : "text-gray-900 dark:text-gray-100"
            )}
          >
            {progressLine}
          </p>
          {totalToday > 0 && (
            <p className="flex flex-wrap items-center gap-x-1 text-sm text-gray-500 dark:text-gray-400">
              <span>{doneToday}/{totalToday} opravljeno</span>
              <span aria-hidden>·</span>
              {allDoneToday ? (
                <span>
                  danes{" "}
                  <span className="font-semibold text-blue-600 dark:text-blue-400">
                    +{potentialPoints} točk
                  </span>
                </span>
              ) : (
                <span>
                  danes{" "}
                  <span className="font-semibold text-blue-600 dark:text-blue-400">
                    +{potentialPoints} točk
                  </span>
                  , če dokončaš vse
                </span>
              )}
              {streakNow > 0 && (
                <span className="inline-flex items-center gap-0.5 text-orange-500 dark:text-orange-400">
                  <span aria-hidden>·</span>
                  <IconFlame className="h-4 w-4" />
                  {streakNow}
                </span>
              )}
            </p>
          )}
        </div>

        {/* opozorilo ob preveč opravkih (le dokler je še kaj za narediti) */}
        {remaining > 0 && totalToday >= 5 ? (
          <p className="text-sm text-amber-600 dark:text-amber-400">
            Pet ali več za en dan — kar ne narediš danes, te čaka jutri + kazenska naloga.
          </p>
        ) : remaining > 0 && totalToday >= 3 ? (
          <p className="text-sm text-amber-600 dark:text-amber-400">
            Fokusiraj se na najpomembnejše.
          </p>
        ) : null}

        {/* tedenske naloge — ločeno od dnevnega cilja, z odštevanjem dni */}
        {visibleWeekly.length > 0 && (
          <div className="flex flex-shrink-0 flex-col gap-2 border-b border-gray-200 pb-4 dark:border-gray-800">
            <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
              Tedenske naloge
            </h2>
            <ul className="space-y-2">
              {visibleWeekly.map((w) => (
                <WeeklyCard
                  key={w.id}
                  item={w}
                  todayStr={todayStr}
                  onToggle={() => toggleWeekly(w)}
                  onToBacklog={() => {
                    setWeekly((prev) => prev.filter((x) => x.id !== w.id));
                    startTransition(async () => {
                      await weeklyToBacklogAction(w.id);
                    });
                  }}
                  onDelete={() => {
                    setWeekly((prev) => prev.filter((x) => x.id !== w.id));
                    startTransition(() => deleteWeeklyAction(w.id));
                  }}
                />
              ))}
            </ul>
          </div>
        )}

        {/* seznam ali prazno stanje */}
        {totalToday === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <IconRocket className="h-10 w-10 text-gray-300 dark:text-gray-600" />
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Danes še nimaš opravkov.
            </p>
            <Button onClick={() => setDialog("today")}>
              <IconPlus />
              Dodaj dodatno nalogo
            </Button>
            <p className="text-xs text-gray-400 dark:text-gray-500">
              Načrt za jutri narediš z gumbom zgoraj.
            </p>
          </div>
        ) : (
          <>
            {laterSection}
            {todaySection}
          </>
        )}

        {/* Misija jutri — zložljiv predogled jutrišnjih ciljev */}
        {tomorrowTasks.length > 0 && (
          <div className="flex flex-shrink-0 flex-col gap-2 border-t border-gray-200 pt-4 dark:border-gray-800">
            <button
              type="button"
              onClick={() => setTomorrowOpen((v) => !v)}
              aria-expanded={tomorrowOpen}
              className="flex items-center gap-2 text-left"
            >
              <IconChevronDown
                className={clsx(
                  "h-4 w-4 flex-shrink-0 text-gray-400 transition-transform",
                  !tomorrowOpen && "-rotate-90"
                )}
              />
              <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                Misija jutri
              </h2>
              <span className="text-sm text-gray-400 dark:text-gray-500">
                ({tomorrowTasks.length})
              </span>
            </button>
            {tomorrowOpen && (
              <ul className="space-y-2">
                {tomorrowTasks.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    showCheckbox={false}
                    onRename={() => setRename({ id: task.id, value: task.title })}
                    onRate={() =>
              setRateDifficulty({
                id: task.id,
                value: task.difficulty != null ? String(task.difficulty) : "",
              })
            }
                    onDelete={() => handleDelete(task.id)}
                    onMoveToBacklog={() => handleMoveToBacklog(task.id)}
                    onRemind={() => setRemindTask(task)}
                  />
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {burst && (
        <Fireworks
          key={`burst-${burst.id}`}
          big={burst.big}
          onDone={() => setBurst(null)}
        />
      )}

      {crash != null && (
        <Crash count={crash} onDone={() => setCrash(null)} />
      )}

      {toast && (
        <div
          key={`toast-${toast.id}`}
          className="pointer-events-none fixed inset-0 z-[70] flex items-center justify-center p-4"
        >
          <div
            role="status"
            aria-live="polite"
            className="vzlet-fire-border max-w-full rounded-xl border-2 border-orange-400 bg-white px-6 py-4 text-center text-lg font-semibold text-gray-900 shadow-2xl dark:bg-gray-900 dark:text-gray-100"
          >
            {toast.text}
          </div>
        </div>
      )}

      <VzletPlanDialog
        open={dialog === "tomorrow"}
        onClose={() => setDialog(null)}
        mode="tomorrow"
        forDate={tomorrowStr}
        tasks={tomorrowTasks}
        onAdd={(title, difficulty, reminders) =>
          addVzletTaskAction(title, tomorrowStr, difficulty, reminders)
        }
        onDelete={handleDelete}
      />
      <VzletPlanDialog
        open={dialog === "today"}
        onClose={() => setDialog(null)}
        mode="today"
        forDate={todayStr}
        tasks={todayTasks}
        onAdd={(title) => addVzletTaskAction(title, todayStr)}
        onDelete={handleDelete}
      />
      <VzletBacklogDialog
        open={dialog === "backlog" || dialog === "backlogAdd"}
        mode={dialog === "backlogAdd" ? "add" : "list"}
        onClose={() => setDialog(null)}
        items={backlog}
        routines={activeRoutines}
        onAdd={addBacklogAction}
        onMove={(id, when) =>
          when === "week"
            ? moveBacklogToWeeklyAction(id, todayStr)
            : moveBacklogToDayAction(id, when === "today" ? todayStr : tomorrowStr)
        }
        onDelete={(id) => {
          setBacklog((prev) => prev.filter((b) => b.id !== id));
          startTransition(() => deleteBacklogAction(id));
        }}
        onAddRoutine={() => setDialog("routineAdd")}
        onDeleteRoutine={(id) => {
          setRoutines((prev) => prev.filter((r) => r.id !== id));
          startTransition(() => deleteRoutineAction(id, todayStr));
        }}
      />
      <VzletRoutineDialog
        open={dialog === "routineAdd"}
        onClose={() => setDialog(null)}
        onAdd={(title, validUntil) =>
          addRoutineAction(title, validUntil, todayStr)
        }
      />
      <VzletReminderDialog
        task={remindTask}
        onClose={() => setRemindTask(null)}
        onSaved={(text) => setToast({ id: ++toastSeq.current, text })}
      />
      <PromptDialog
        open={rename !== null}
        onClose={() => setRename(null)}
        title="Preimenuj opravilo"
        label="Opravilo"
        initialValue={rename?.value ?? ""}
        onSubmit={async (value) => {
          if (rename) await renameVzletTaskAction(rename.id, value);
        }}
      />
      <PromptDialog
        open={rateDifficulty !== null}
        onClose={() => setRateDifficulty(null)}
        title="Oceni težavnost"
        label="Težavnost (1–10)"
        placeholder="npr. 5"
        initialValue={rateDifficulty?.value ?? ""}
        submitLabel="Shrani"
        onSubmit={async (value) => {
          if (!rateDifficulty) return;
          const n = Number(value);
          if (!Number.isInteger(n)) {
            return { error: "Vnesi celo število med 1 in 10." };
          }
          return setVzletTaskDifficultyAction(rateDifficulty.id, n);
        }}
      />
    </div>
  );
}
