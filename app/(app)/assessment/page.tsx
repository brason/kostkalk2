import { saveDietAssessment } from "@/app/(app)/actions";
import { requireClinician } from "@/lib/auth";
import { buildSummary } from "@/lib/analysis-summary";
import { AssessmentWorkspace } from "@/components/app/assessment-workspace";
import type {
  DietAnalysisDebug,
  DietAnalysisResolvedRow,
  DietAnalysisResponse,
} from "@/lib/diet-analysis-types";
import type {
  DietAssessmentRecord,
  PatientRecord,
} from "@/lib/database-types";

export default async function AssessmentPage({
  searchParams,
}: {
  searchParams: Promise<{ assessmentId?: string }>;
}) {
  const params = await searchParams;
  const { supabase } = await requireClinician();

  const [{ data: patients }, { data: assessment }] = await Promise.all([
    supabase
      .from("patients")
      .select("*")
      .order("updated_at", { ascending: false }),
    params.assessmentId
      ? supabase
          .from("diet_assessments")
          .select("*")
          .eq("id", params.assessmentId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  let initialResponse: DietAnalysisResponse | null = null;

  if (assessment?.latest_run_id) {
    const { data: run } = await supabase
      .from("diet_assessment_runs")
      .select("*")
      .eq("id", assessment.latest_run_id)
      .maybeSingle();

    if (run) {
      const rows = (run.resolved_rows_json ?? []) as DietAnalysisResolvedRow[];
      const debug = {
        meal_count: 0,
        entry_count: 0,
        normalized_row_count: 0,
        extraction_warnings: [],
        normalization_warnings: [],
        ...(run.debug_json ?? {}),
      } as DietAnalysisDebug;

      initialResponse = {
        run,
        rows,
        summary: buildSummary(String(run.id), rows),
        debug,
      };
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-semibold uppercase tracking-[0.22em] text-muted-foreground">
          Arbeidsflate
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Kostvurdering</h1>
        <p className="mt-2 max-w-3xl text-muted-foreground">
          Kjør strukturell analyse direkte under konsultasjonen, knytt vurderingen til pasienten, og lagre den som et arbeidsgrunnlag for oppfølging.
        </p>
      </div>

      <AssessmentWorkspace
        patients={(patients ?? []) as PatientRecord[]}
        initialAssessment={(assessment ?? null) as DietAssessmentRecord | null}
        initialResponse={initialResponse}
        saveAssessmentAction={saveDietAssessment}
      />
    </div>
  );
}
