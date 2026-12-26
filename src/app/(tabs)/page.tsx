import { Suspense } from "react";
import { todayAR } from "@/lib/dates";
import { requireUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { Loading } from "@/ui/components/loading";
import { pickDate } from "@/ui/params";
import { getHoyView } from "@/ui/view-models/hoy";
import { JobsWatcher } from "./jobs-watcher";
import { DateNav } from "./date-nav";
import { MealSection } from "./meal-section";
import { NoGoalsCard } from "./no-goals-card";
import { SuggestButton, SuggestionCard } from "./suggestions";
import { SummaryCard } from "./summary-card";
import { WaterCard } from "./water-card";

/**
 * El título es estático (va en el shell prerenderizado). Todo lo que lee la base o el reloj va en
 * HoyContent, dentro de <Suspense>, después de `await requireUser()` y `await searchParams`.
 */
export default function HoyPage(props: PageProps<"/">) {
  return (
    <main>
      <h1 className="mt-1 mb-0.5 font-titulo text-[34px] leading-tight tracking-tight">Hoy</h1>
      <Suspense fallback={<Loading />}>
        <HoyContent searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

async function HoyContent({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  await requireUser();
  const { fecha } = await searchParams;
  const view = getHoyView(getAppDb(), pickDate(fecha, todayAR()));
  return (
    <>
      {view.hasOpenJobs && <JobsWatcher />}
      <DateNav date={view.date} />
      {view.goals && view.remaining ? (
        <SummaryCard goals={view.goals} totals={view.totals} remaining={view.remaining} />
      ) : (
        <NoGoalsCard totals={view.totals} />
      )}
      {view.canSuggest && <SuggestButton date={view.date} />}
      {/* key con el id: otra sugerencia es otra tarjeta. Lo que depende del estado se vuelve a montar adentro. */}
      {view.suggestion && <SuggestionCard key={view.suggestion.id} suggestion={view.suggestion} />}
      <WaterCard date={view.date} water={view.water} />
      <h2 className="etiqueta mx-4 mt-4 mb-1.5">Comidas</h2>
      <div className="lista">
        {view.meals.map((meal) => (
          <MealSection key={meal.meal} date={view.date} meal={meal} />
        ))}
      </div>
    </>
  );
}
