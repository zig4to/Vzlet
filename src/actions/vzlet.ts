"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAuthUser } from "@/lib/supabase/auth";
import {
  getMyVzletSharing,
  getVzletSharedTasks,
  getVzletSharers,
} from "@/lib/data/vzlet";
import {
  addDaysStr,
  isLaterTask,
  isSameDayAdded,
  liveDayPoints,
  WEEKLY_DAYS,
  WEEKLY_EXPIRED_POINTS,
  weeklyPointsByDay,
} from "@/lib/vzlet/score";
// AI ocena težavnosti je začasno izklopljena — težavnost uporabnik vnese
// ročno (neobvezno) ob dodajanju ali kasneje prek "Oceni težavnost".
// import { rateTaskDifficulty } from "@/lib/ai/difficulty";
import type {
  VzletSharedTask,
  VzletSharer,
  VzletTaskSnapshotEntry,
} from "@/lib/types/database.types";

export type VzletFormState = { error?: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PENALTY_PER_SETTLE = 5;

type Supa = Awaited<ReturnType<typeof createClient>>;

// Eksplicitni user_id filter je nujen povsod, kjer beremo pisi_vzlet_tasks/
// pisi_vzlet_days brez omejitve na en id — RLS sama po sebi ne zadostuje,
// ker "shared" police (za Tabla/Cilji drugih) dovolijo tudi branje podatkov
// drugih uporabnikov, ki delijo cilje (glej tudi src/lib/data/vzlet.ts).
async function nextVzletPosition(
  supabase: Supa,
  userId: string,
  forDate: string
): Promise<number> {
  const { data } = await supabase
    .from("pisi_vzlet_tasks")
    .select("position")
    .eq("user_id", userId)
    .eq("for_date", forDate)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.position ?? 0) + 1;
}

export async function addVzletTaskAction(
  title: string,
  forDate: string,
  manualDifficulty: number | null = null,
  /** ISO časi opomnikov (izračunani na klientu v lokalnem času). */
  reminders: string[] = []
): Promise<VzletFormState> {
  const clean = title.trim();
  if (!clean) return { error: "Opravilo ne sme biti prazno." };
  if (!DATE_RE.test(forDate)) return { error: "Neveljaven datum." };
  if (
    manualDifficulty != null &&
    (!Number.isInteger(manualDifficulty) ||
      manualDifficulty < 1 ||
      manualDifficulty > 10)
  ) {
    return { error: "Težavnost mora biti celo število med 1 in 10." };
  }

  const supabase = await createClient();
  const user = await getAuthUser(supabase);
  if (!user) return { error: "Nisi prijavljen." };
  const position = await nextVzletPosition(supabase, user.id, forDate);

  // Dodatne (isti dan dodane) naloge so vedno vredne 1 bonus točko — ocene
  // zanje ne shranimo, ker je pri točkovanju ne uporabimo.
  const nowUtcDateStr = new Date().toISOString().slice(0, 10);
  const isLater = isSameDayAdded(nowUtcDateStr, forDate);
  // const difficulty = isLater ? null : await rateTaskDifficulty(clean);
  const difficulty = isLater ? null : manualDifficulty;

  const { data: task, error } = await supabase
    .from("pisi_vzlet_tasks")
    .insert({
      title: clean.slice(0, 500),
      for_date: forDate,
      position,
      difficulty,
    })
    .select("id, title")
    .single();

  if (error) return { error: "Napaka pri dodajanju: " + error.message };

  if (reminders.length) {
    const res = await insertReminders(supabase, task.id, task.title, reminders);
    if (res.error) return res;
  }

  revalidatePath("/", "layout");
  return {};
}

async function insertReminders(
  supabase: Supa,
  taskId: string,
  title: string,
  isoTimes: string[]
): Promise<VzletFormState> {
  const now = Date.now();
  const valid = [...new Set(isoTimes)]
    .map((s) => new Date(s))
    .filter((d) => !Number.isNaN(d.getTime()) && d.getTime() > now)
    .slice(0, 12);
  if (!valid.length) return { error: "Izbrane ure so že mimo." };
  const { error } = await supabase.from("pisi_vzlet_reminders").insert(
    valid.map((d) => ({
      task_id: taskId,
      title: title.slice(0, 200),
      remind_at: d.toISOString(),
    }))
  );
  return error ? { error: "Napaka pri shranjevanju opomnika: " + error.message } : {};
}

/** Opomniki za obstoječe opravilo (meni "Dodaj opomnik"). */
export async function addVzletRemindersAction(
  taskId: string,
  isoTimes: string[]
): Promise<VzletFormState> {
  const supabase = await createClient();
  const user = await getAuthUser(supabase);
  if (!user) return { error: "Nisi prijavljen." };
  const { data: task } = await supabase
    .from("pisi_vzlet_tasks")
    .select("id, title")
    .eq("id", taskId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!task) return { error: "Opravila ni več." };
  return insertReminders(supabase, task.id, task.title, isoTimes);
}

/** Prihodnji, še neposlani opomniki opravila (ISO časi). */
export async function getVzletRemindersAction(taskId: string): Promise<string[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("pisi_vzlet_reminders")
    .select("remind_at")
    .eq("task_id", taskId)
    .is("sent_at", null)
    .order("remind_at");
  return (data ?? []).map((r) => r.remind_at);
}

/** Izbriše vse neposlane opomnike opravila. */
export async function clearVzletRemindersAction(taskId: string): Promise<VzletFormState> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("pisi_vzlet_reminders")
    .delete()
    .eq("task_id", taskId)
    .is("sent_at", null);
  return error ? { error: error.message } : {};
}

/** Testno obvestilo: zapadel opomnik brez opravila + takojšen klic pošiljatelja. */
export async function sendTestPushAction(): Promise<{ ok: boolean; message: string }> {
  const supabase = await createClient();
  const user = await getAuthUser(supabase);
  if (!user) return { ok: false, message: "Nisi prijavljen." };
  const { error } = await supabase.from("pisi_vzlet_reminders").insert({
    title: "Obvestila delujejo.",
    remind_at: new Date().toISOString(),
  });
  if (error) return { ok: false, message: error.message };
  try {
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/vzlet-reminders`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }
    );
    const j = (await res.json()) as { ok?: boolean; sent?: number; error?: string };
    if (!j.ok) return { ok: false, message: j.error ?? `Napaka ${res.status}` };
    return j.sent
      ? { ok: true, message: `Poslano na ${j.sent} napravo/e.` }
      : { ok: false, message: "Ni naročenih naprav (ali pa je cron obvestilo že poslal)." };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/** Ročni vnos ali sprememba težavnosti obstoječega opravila. */
export async function setVzletTaskDifficultyAction(
  id: string,
  value: number
): Promise<VzletFormState> {
  if (!Number.isInteger(value) || value < 1 || value > 10) {
    return { error: "Težavnost mora biti celo število med 1 in 10." };
  }
  const supabase = await createClient();
  const { error } = await supabase
    .from("pisi_vzlet_tasks")
    .update({ difficulty: value })
    .eq("id", id);

  if (error) return { error: "Napaka pri shranjevanju: " + error.message };

  revalidatePath("/", "layout");
  return {};
}

export async function toggleVzletTaskAction(
  id: string,
  done: boolean
): Promise<void> {
  const supabase = await createClient();
  await supabase
    .from("pisi_vzlet_tasks")
    .update({ done, done_at: done ? new Date().toISOString() : null })
    .eq("id", id);
  revalidatePath("/", "layout");
}

export async function renameVzletTaskAction(
  id: string,
  title: string
): Promise<void> {
  const clean = title.trim();
  if (!clean) return;
  const supabase = await createClient();
  await supabase
    .from("pisi_vzlet_tasks")
    .update({ title: clean.slice(0, 500) })
    .eq("id", id);
  revalidatePath("/", "layout");
}

export async function deleteVzletTaskAction(id: string): Promise<void> {
  const supabase = await createClient();
  await supabase.from("pisi_vzlet_tasks").delete().eq("id", id);
  revalidatePath("/", "layout");
}

/**
 * Trajen posnetek opravil za en dan — shrani se v `pisi_vzlet_days.
 * tasks_snapshot`, da je pogled "Zadnji dnevi" pravilen tudi potem, ko so
 * neopravljena opravila premaknjena na kasnejši dan (glej 0008 migracijo).
 */
function buildSnapshot(
  dayTasks: {
    title: string;
    done: boolean;
    is_penalty: boolean;
    difficulty: number | null;
    for_date: string;
    created_at: string;
    routine_id: string | null;
  }[]
): VzletTaskSnapshotEntry[] {
  return dayTasks.map((t) => ({
    title: t.title,
    done: t.done,
    isPenalty: t.is_penalty,
    isLater: isLaterTask(t, t.created_at.slice(0, 10)),
    difficulty: t.difficulty,
  }));
}

function pickPenalties(titles: string[], count: number): string[] {
  if (titles.length === 0) return [];
  const shuffled = [...titles].sort(() => Math.random() - 0.5);
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(shuffled[i % shuffled.length]);
  return out;
}

/**
 * Zaključi pretekle dneve: zapiše točke v `pisi_vzlet_days`, za zamujene dneve
 * doda kazenska opravila iz bazena, nato prenese neopravljena na `todayStr`.
 * Idempotentno — že zaključeni dnevi se preskočijo.
 */
export async function settleVzletAction(
  todayStr: string
): Promise<{ missedDays: number; penaltyAdded: number }> {
  if (!DATE_RE.test(todayStr)) return { missedDays: 0, penaltyAdded: 0 };
  const supabase = await createClient();
  const user = await getAuthUser(supabase);
  if (!user) return { missedDays: 0, penaltyAdded: 0 };

  const [{ data: pastTasks }, { data: settledDays }] = await Promise.all([
    supabase
      .from("pisi_vzlet_tasks")
      .select(
        "title, for_date, done, is_penalty, difficulty, created_at, routine_id"
      )
      .eq("user_id", user.id)
      .lt("for_date", todayStr),
    supabase
      .from("pisi_vzlet_days")
      .select("day, all_done, settled_at")
      .eq("user_id", user.id)
      .lt("day", todayStr),
  ]);

  // Tedenske naloge s pretečenim rokom: -25 na dan roka, nazaj na splošni seznam.
  const { data: overdue } = await supabase
    .from("pisi_vzlet_weekly")
    .update({ status: "expired" })
    .eq("user_id", user.id)
    .eq("status", "open")
    .lt("due_date", todayStr)
    .select("title, due_date");
  if (overdue?.length) {
    const base = await nextBacklogPosition(supabase);
    await supabase.from("pisi_vzlet_backlog").insert(
      overdue.map((w, i) => ({ title: w.title, position: base + i }))
    );
  }
  // Točke tedenskih nalog po preteklih dneh (+5 opravljene, -25 potekle).
  const { data: weeklyRows } = await supabase
    .from("pisi_vzlet_weekly")
    .select("status, done_on, due_date")
    .eq("user_id", user.id)
    .neq("status", "open");
  const weeklyByDay = weeklyPointsByDay(weeklyRows ?? []);

  const byDay = new Map<string, NonNullable<typeof pastTasks>>();
  for (const t of pastTasks ?? []) {
    const arr = byDay.get(t.for_date) ?? [];
    arr.push(t);
    byDay.set(t.for_date, arr);
  }
  // Dnevi, ki so že poravnani (`settled_at`) ali v celoti (živo) zaključeni,
  // se ne dotikamo. Brez tega bi se zamujen dan ob vsakem nalaganju ponovno
  // ocenil — po prenosu neopravljenih nalog na njem ostanejo le opravljene,
  // kar je dalo ponovno -125 + nove kazni (ali pa tiho "uspešen" dan).
  const alreadyFinal = new Set(
    (settledDays ?? [])
      .filter((d) => d.all_done || d.settled_at != null)
      .map((d) => d.day)
  );
  const settledAt = new Date().toISOString();

  const rows: {
    user_id: string;
    day: string;
    points: number;
    tasks_total: number;
    tasks_done: number;
    all_done: boolean;
    tasks_snapshot: VzletTaskSnapshotEntry[];
    settled_at: string;
  }[] = [];
  let missedDays = 0;
  for (const [day, dayTasks] of byDay) {
    if (dayTasks.length < 1 || alreadyFinal.has(day)) continue;
    const live = liveDayPoints(dayTasks);
    // Zamujen je samo dan z vnaprej načrtovanimi (core) opravili, ki niso
    // bila vsa opravljena. Dan s samimi dodatnimi nalogami obdrži svoje
    // bonus točke in ne prinese kazni.
    const missed = live.hasCore && !live.allDone;
    const points = (missed ? -125 : live.points) + (weeklyByDay.get(day) ?? 0);
    rows.push({
      user_id: user.id,
      day,
      points,
      tasks_total: live.tasksTotal,
      tasks_done: live.tasksDone,
      all_done: live.allDone,
      tasks_snapshot: buildSnapshot(dayTasks),
      settled_at: settledAt,
    });
    if (missed) missedDays += 1;
  }

  if (rows.length > 0) {
    await supabase
      .from("pisi_vzlet_days")
      .upsert(rows, { onConflict: "user_id,day" });
  }

  // Pravkar potekle tedenske naloge na dnevih, ki zgoraj NISO bili na novo
  // ocenjeni (že dokončni ali brez opravil): -25 prištej obstoječi vrstici.
  const recomputed = new Set(rows.map((r) => r.day));
  const penaltyByDay = new Map<string, number>();
  for (const w of overdue ?? []) {
    if (recomputed.has(w.due_date)) continue;
    penaltyByDay.set(
      w.due_date,
      (penaltyByDay.get(w.due_date) ?? 0) + WEEKLY_EXPIRED_POINTS
    );
  }
  for (const [day, delta] of penaltyByDay) {
    const { data: row } = await supabase
      .from("pisi_vzlet_days")
      .select("points")
      .eq("user_id", user.id)
      .eq("day", day)
      .maybeSingle();
    if (row) {
      await supabase
        .from("pisi_vzlet_days")
        .update({ points: row.points + delta })
        .eq("user_id", user.id)
        .eq("day", day);
    } else {
      await supabase.from("pisi_vzlet_days").insert({
        user_id: user.id,
        day,
        points: delta,
        tasks_total: 0,
        tasks_done: 0,
        all_done: false,
        tasks_snapshot: [],
        settled_at: settledAt,
      });
    }
  }

  // Kazenska opravila za zamujene dneve.
  let penaltyAdded = 0;
  if (missedDays > 0) {
    const { data: pool } = await supabase
      .from("pisi_vzlet_penalty_pool")
      .select("title");
    const titles = pickPenalties(
      (pool ?? []).map((p) => p.title),
      Math.min(missedDays, MAX_PENALTY_PER_SETTLE)
    );
    if (titles.length > 0) {
      const base = await nextVzletPosition(supabase, user.id, todayStr);
      await supabase.from("pisi_vzlet_tasks").insert(
        titles.map((title, i) => ({
          title,
          for_date: todayStr,
          is_penalty: true,
          position: base + i,
        }))
      );
      penaltyAdded = titles.length;
    }
  }

  // Neopravljene pretekle kopije rutin se ne prenašajo — dan je zanje že
  // poravnan, rutina pa ima za danes svojo kopijo (prenos bi tudi kršil
  // unikatnost `routine_id, for_date` in s tem podrl celoten UPDATE spodaj).
  await supabase
    .from("pisi_vzlet_tasks")
    .delete()
    .eq("user_id", user.id)
    .eq("done", false)
    .lt("for_date", todayStr)
    .not("routine_id", "is", null);

  // Prenos neopravljenih preteklih opravil na danes.
  await supabase
    .from("pisi_vzlet_tasks")
    .update({ for_date: todayStr })
    .eq("user_id", user.id)
    .eq("done", false)
    .lt("for_date", todayStr);

  await generateRoutineTasks(supabase, user.id, todayStr);

  revalidatePath("/", "layout");
  return { missedDays, penaltyAdded };
}

/**
 * Sprotna (živa) sinhronizacija točk za DANAŠNJI dan v `pisi_vzlet_days` —
 * kliče se ob vsaki spremembi današnjih opravil, da se točke takoj poznajo
 * na strani "Napredek" in v "Tabli", namesto da čakajo na jutrišnjo
 * `settleVzletAction`. Glej `liveDayPoints` za pravila (vnaprej načrtovana
 * opravila štejejo šele, ko je dan v celoti zaključen; kasneje dodana
 * opravila +1 takoj ob vsakem odkljukanju).
 */
export async function syncTodayPointsAction(todayStr: string): Promise<void> {
  if (!DATE_RE.test(todayStr)) return;
  const supabase = await createClient();
  const user = await getAuthUser(supabase);
  if (!user) return;

  const { data: todayTasks } = await supabase
    .from("pisi_vzlet_tasks")
    .select("title, done, created_at, for_date, is_penalty, difficulty, routine_id")
    .eq("user_id", user.id)
    .eq("for_date", todayStr);

  // Danes opravljene tedenske naloge (+5 vsaka).
  const { data: weeklyToday } = await supabase
    .from("pisi_vzlet_weekly")
    .select("status, done_on, due_date")
    .eq("user_id", user.id)
    .eq("status", "done")
    .eq("done_on", todayStr);
  const weeklyPoints = weeklyPointsByDay(weeklyToday ?? []).get(todayStr) ?? 0;

  if ((!todayTasks || todayTasks.length === 0) && weeklyPoints === 0) {
    await supabase
      .from("pisi_vzlet_days")
      .delete()
      .eq("user_id", user.id)
      .eq("day", todayStr);
    revalidatePath("/", "layout");
    return;
  }

  const live = liveDayPoints(todayTasks ?? []);

  await supabase.from("pisi_vzlet_days").upsert(
    {
      user_id: user.id,
      day: todayStr,
      points: live.points + weeklyPoints,
      tasks_total: live.tasksTotal,
      tasks_done: live.tasksDone,
      all_done: live.allDone,
      tasks_snapshot: buildSnapshot(todayTasks ?? []),
    },
    { onConflict: "user_id,day" }
  );

  revalidatePath("/", "layout");
}

// ===== Tedenske naloge =====

/** S splošnega seznama med tedenske naloge (rok čez 7 dni). */
export async function moveBacklogToWeeklyAction(
  id: string,
  todayStr: string
): Promise<VzletFormState> {
  if (!DATE_RE.test(todayStr)) return { error: "Neveljaven datum." };
  const supabase = await createClient();
  const { data: item } = await supabase
    .from("pisi_vzlet_backlog")
    .select("title")
    .eq("id", id)
    .maybeSingle();
  if (!item) return { error: "Opravila ni več na seznamu." };

  const { error } = await supabase.from("pisi_vzlet_weekly").insert({
    title: item.title,
    due_date: addDaysStr(todayStr, WEEKLY_DAYS),
  });
  if (error) return { error: "Napaka pri dodajanju: " + error.message };

  await supabase.from("pisi_vzlet_backlog").delete().eq("id", id);
  revalidatePath("/", "layout");
  return {};
}

/** Odkljukaj / odznači tedensko nalogo (točke prišteje syncTodayPointsAction). */
export async function toggleWeeklyAction(
  id: string,
  done: boolean,
  todayStr: string
): Promise<VzletFormState> {
  if (!DATE_RE.test(todayStr)) return { error: "Neveljaven datum." };
  const supabase = await createClient();
  const q = supabase
    .from("pisi_vzlet_weekly")
    .update(done ? { status: "done", done_on: todayStr } : { status: "open", done_on: null })
    .eq("id", id);
  // Odznačiti je mogoče le na dan opravljanja (pretekli dnevi so že poravnani).
  const { error } = done
    ? await q.eq("status", "open").gte("due_date", todayStr)
    : await q.eq("status", "done").eq("done_on", todayStr);
  if (error) return { error: error.message };
  await syncTodayPointsAction(todayStr);
  return {};
}

/** Tedensko nalogo vrne na splošni seznam (brez kazni). */
export async function weeklyToBacklogAction(id: string): Promise<VzletFormState> {
  const supabase = await createClient();
  const { data: w } = await supabase
    .from("pisi_vzlet_weekly")
    .select("title")
    .eq("id", id)
    .eq("status", "open")
    .maybeSingle();
  if (!w) return { error: "Naloge ni več." };
  const res = await addBacklogAction(w.title);
  if (res.error) return res;
  await supabase.from("pisi_vzlet_weekly").delete().eq("id", id);
  revalidatePath("/", "layout");
  return {};
}

export async function deleteWeeklyAction(id: string): Promise<void> {
  const supabase = await createClient();
  await supabase.from("pisi_vzlet_weekly").delete().eq("id", id).eq("status", "open");
  revalidatePath("/", "layout");
}

// ===== Kazenski seznam (pool) =====

async function nextPenaltyPoolPosition(supabase: Supa): Promise<number> {
  const { data } = await supabase
    .from("pisi_vzlet_penalty_pool")
    .select("position")
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.position ?? 0) + 1;
}

export async function addPenaltyPoolAction(
  _prevState: VzletFormState,
  formData: FormData
): Promise<VzletFormState> {
  const clean = String(formData.get("title") ?? "").trim();
  if (!clean) return { error: "Vnos ne sme biti prazen." };

  const supabase = await createClient();
  const position = await nextPenaltyPoolPosition(supabase);
  const { error } = await supabase
    .from("pisi_vzlet_penalty_pool")
    .insert({ title: clean.slice(0, 500), position });

  if (error) return { error: "Napaka pri dodajanju: " + error.message };
  revalidatePath("/", "layout");
  return {};
}

export async function deletePenaltyPoolAction(id: string): Promise<void> {
  const supabase = await createClient();
  await supabase.from("pisi_vzlet_penalty_pool").delete().eq("id", id);
  revalidatePath("/", "layout");
}

// ===== Splošni seznam opravil (backlog) =====

async function nextBacklogPosition(supabase: Supa): Promise<number> {
  const { data } = await supabase
    .from("pisi_vzlet_backlog")
    .select("position")
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.position ?? 0) + 1;
}

export async function addBacklogAction(title: string): Promise<VzletFormState> {
  const clean = title.trim();
  if (!clean) return { error: "Opravilo ne sme biti prazno." };

  const supabase = await createClient();
  const position = await nextBacklogPosition(supabase);
  const { error } = await supabase
    .from("pisi_vzlet_backlog")
    .insert({ title: clean.slice(0, 500), position });

  if (error) return { error: "Napaka pri dodajanju: " + error.message };
  revalidatePath("/", "layout");
  return {};
}

export async function deleteBacklogAction(id: string): Promise<void> {
  const supabase = await createClient();
  await supabase.from("pisi_vzlet_backlog").delete().eq("id", id);
  revalidatePath("/", "layout");
}

/**
 * Prestavi opravilo s splošnega seznama med opravila za `forDate` (danes ali
 * jutri). Za točkovanje velja enako kot pri ročnem dodajanju: prestavljeno
 * za danes je "dodatna naloga" (+1), za jutri pa vnaprej načrtovano (core).
 */
export async function moveBacklogToDayAction(
  id: string,
  forDate: string
): Promise<VzletFormState> {
  const supabase = await createClient();
  const { data: item } = await supabase
    .from("pisi_vzlet_backlog")
    .select("title")
    .eq("id", id)
    .maybeSingle();
  if (!item) return { error: "Opravila ni več na seznamu." };

  const res = await addVzletTaskAction(item.title, forDate);
  if (res.error) return res;

  await supabase.from("pisi_vzlet_backlog").delete().eq("id", id);
  revalidatePath("/", "layout");
  return {};
}

/**
 * Obratno od `moveBacklogToDayAction`: neopravljeno opravilo vrne na splošni
 * seznam (npr. ko je bilo s seznama izbrano ponesreči).
 */
export async function moveTaskToBacklogAction(
  id: string
): Promise<VzletFormState> {
  const supabase = await createClient();
  const { data: task } = await supabase
    .from("pisi_vzlet_tasks")
    .select("title")
    .eq("id", id)
    .maybeSingle();
  if (!task) return { error: "Opravila ni več." };

  const res = await addBacklogAction(task.title);
  if (res.error) return res;

  await supabase.from("pisi_vzlet_tasks").delete().eq("id", id);
  revalidatePath("/", "layout");
  return {};
}

/**
 * Neopravljeno današnje opravilo prestavi na `tomorrowStr` — cena za odlog je
 * ena kazenska naloga iz bazena za jutri, za kazensko nalogo pa dve (če je
 * bazen prazen, kazni ni).
 * `created_at` ostane, zato je prestavljeno opravilo jutri core.
 */
export async function moveTaskToTomorrowAction(
  id: string,
  tomorrowStr: string
): Promise<VzletFormState> {
  if (!DATE_RE.test(tomorrowStr)) return { error: "Neveljaven datum." };
  const supabase = await createClient();
  const user = await getAuthUser(supabase);
  if (!user) return { error: "Nisi prijavljen." };

  const { data: task } = await supabase
    .from("pisi_vzlet_tasks")
    .select("is_penalty")
    .eq("id", id)
    .eq("done", false)
    .maybeSingle();
  if (!task) return { error: "Opravila ni več." };

  const position = await nextVzletPosition(supabase, user.id, tomorrowStr);
  const { error } = await supabase
    .from("pisi_vzlet_tasks")
    .update({ for_date: tomorrowStr, position })
    .eq("id", id);
  if (error) return { error: "Napaka pri prestavljanju: " + error.message };

  // Odlog kazenske naloge je dražji: dve novi kazni namesto ene.
  const { data: pool } = await supabase
    .from("pisi_vzlet_penalty_pool")
    .select("title");
  const titles = pickPenalties(
    (pool ?? []).map((p) => p.title),
    task.is_penalty ? 2 : 1
  );
  if (titles.length > 0) {
    await supabase.from("pisi_vzlet_tasks").insert(
      titles.map((title, i) => ({
        title,
        for_date: tomorrowStr,
        is_penalty: true,
        position: position + 1 + i,
      }))
    );
  }

  revalidatePath("/", "layout");
  return {};
}

// ===== Rutinski seznam opravil =====

async function nextRoutinePosition(supabase: Supa): Promise<number> {
  const { data } = await supabase
    .from("pisi_vzlet_routines")
    .select("position")
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.position ?? 0) + 1;
}

/** `YYYY-MM-DD` + `n` dni (koledarsko, brez časovnih pasov). */
function addDays(dateStr: string, n: number): string {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Samodejno doda kopije veljavnih rutin med opravila za danes in jutri
 * (jutrišnja kopija je tako že "cilj za jutri"). Kopije imajo `routine_id`
 * in zato vedno štejejo kot core (`isLaterTask`). `generated_until` si
 * zapomni zadnji že ustvarjeni dan, da se ročno izbrisana kopija ne vrne;
 * unikatni indeks `routine_id, for_date` + `ignoreDuplicates` pa varuje
 * pred podvojitvami ob hkratnih klicih (npr. dva odprta zavihka).
 */
async function generateRoutineTasks(
  supabase: Supa,
  userId: string,
  todayStr: string
): Promise<void> {
  const { data: routines } = await supabase
    .from("pisi_vzlet_routines")
    .select("id, title, valid_until, generated_until")
    .eq("user_id", userId)
    .gte("valid_until", todayStr);
  if (!routines || routines.length === 0) return;

  const tomorrowStr = addDays(todayStr, 1);
  const positions = new Map<string, number>();
  for (const r of routines) {
    const from =
      r.generated_until && r.generated_until >= todayStr
        ? addDays(r.generated_until, 1)
        : todayStr;
    const to = r.valid_until < tomorrowStr ? r.valid_until : tomorrowStr;
    if (from > to) continue;

    const rows = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const pos =
        positions.get(d) ?? (await nextVzletPosition(supabase, userId, d));
      positions.set(d, pos + 1);
      rows.push({ title: r.title, for_date: d, routine_id: r.id, position: pos });
    }
    const { error } = await supabase
      .from("pisi_vzlet_tasks")
      .upsert(rows, { onConflict: "routine_id,for_date", ignoreDuplicates: true });
    if (error) continue;
    await supabase
      .from("pisi_vzlet_routines")
      .update({ generated_until: to })
      .eq("id", r.id);
  }
}

/**
 * `validUntil` = zadnji dan veljavnosti, `todayStr` = današnji datum —
 * oba `YYYY-MM-DD` v lokalnem času klienta. Kopija za danes (in jutri) se
 * doda takoj.
 */
export async function addRoutineAction(
  title: string,
  validUntil: string,
  todayStr: string
): Promise<VzletFormState> {
  const clean = title.trim();
  if (!clean) return { error: "Opravilo ne sme biti prazno." };
  if (!DATE_RE.test(validUntil) || !DATE_RE.test(todayStr)) {
    return { error: "Neveljaven datum." };
  }

  const supabase = await createClient();
  const user = await getAuthUser(supabase);
  if (!user) return { error: "Nisi prijavljen." };
  const position = await nextRoutinePosition(supabase);
  const { error } = await supabase
    .from("pisi_vzlet_routines")
    .insert({ title: clean.slice(0, 500), valid_until: validUntil, position });

  if (error) return { error: "Napaka pri dodajanju: " + error.message };
  await generateRoutineTasks(supabase, user.id, todayStr);
  revalidatePath("/", "layout");
  return {};
}

/**
 * Izbriše rutino in njene še neopravljene kopije od `todayStr` naprej;
 * opravljene in pretekle kopije ostanejo (z `routine_id = null`).
 */
export async function deleteRoutineAction(
  id: string,
  todayStr: string
): Promise<void> {
  const supabase = await createClient();
  if (DATE_RE.test(todayStr)) {
    await supabase
      .from("pisi_vzlet_tasks")
      .delete()
      .eq("routine_id", id)
      .eq("done", false)
      .gte("for_date", todayStr);
  }
  await supabase.from("pisi_vzlet_routines").delete().eq("id", id);
  revalidatePath("/", "layout");
}

// ===== Deljenje dnevnih ciljev =====

/** Vklopi/izklopi deljenje. Vrne dejansko shranjeno stanje. */
export async function setVzletSharingAction(shared: boolean): Promise<boolean> {
  const supabase = await createClient();
  const user = await getAuthUser(supabase);
  if (!user) return false;

  const displayName = (user.email?.split("@")[0] ?? "Uporabnik").slice(0, 60);

  const { error } = await supabase
    .from("pisi_vzlet_sharing")
    .upsert(
      { user_id: user.id, shared, display_name: displayName },
      { onConflict: "user_id" }
    );
  if (error) return !shared;

  revalidatePath("/", "layout");
  return shared;
}

/** Trenutno stanje deljenja za prijavljenega uporabnika. */
export async function getMyVzletSharingAction(): Promise<boolean> {
  const supabase = await createClient();
  return getMyVzletSharing(supabase);
}

/** Osebe, ki trenutno delijo svoje cilje. */
export async function getVzletSharersAction(): Promise<VzletSharer[]> {
  const supabase = await createClient();
  return getVzletSharers(supabase);
}

/** Cilji izbrane osebe (za pogled „Cilji drugih“). */
export async function getVzletSharedTasksAction(
  userId: string
): Promise<VzletSharedTask[]> {
  if (!userId) return [];
  const supabase = await createClient();
  return getVzletSharedTasks(supabase, userId);
}
