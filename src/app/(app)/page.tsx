import { createClient } from "@/lib/supabase/server";
import {
  getVzletBacklog,
  getVzletDays,
  getVzletRoutines,
  getVzletTasks,
  getVzletWeekly,
} from "@/lib/data/vzlet";
import VzletBoard from "@/components/vzlet/VzletBoard";

// „Vzlet“ / Misije — dnevni fokus na najpomembnejša opravila.
export default async function VzletPage() {
  const supabase = await createClient();
  const [tasks, days, backlog, routines, weekly] = await Promise.all([
    getVzletTasks(supabase),
    getVzletDays(supabase),
    getVzletBacklog(supabase),
    getVzletRoutines(supabase),
    getVzletWeekly(supabase),
  ]);

  return (
    <VzletBoard
      weekly={weekly}
      tasks={tasks}
      days={days}
      backlog={backlog}
      routines={routines}
    />
  );
}
