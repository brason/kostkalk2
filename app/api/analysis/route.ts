import { NextResponse } from "next/server";
import { runDietAnalysis } from "@/lib/diet-analysis-service";
import { buildSummary } from "@/lib/analysis-summary";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Ikke innlogget." }, { status: 401 });
  }

  const body = (await request.json()) as {
    text?: string;
    patientId?: string | null;
    assessmentId?: string | null;
  };

  try {
    const result = await runDietAnalysis({
      text: body.text,
    });

    const completedAt = new Date().toISOString();
    const insertPayload = {
      assessment_id:
        typeof body.assessmentId === "string" && body.assessmentId.trim()
          ? body.assessmentId
          : null,
      patient_id:
        typeof body.patientId === "string" && body.patientId.trim()
          ? body.patientId
          : null,
      owner_user_id: user.id,
      status: "completed",
      model_name: result.modelName,
      input_text: typeof body.text === "string" ? body.text : "",
      input_payload: {
        text_length: String(body.text || "").length,
      },
      raw_response_text: result.rawResponseText,
      raw_extraction_json: result.extractionPayload,
      resolved_rows_json: result.rows,
      summary_snapshot: result.summary,
      debug_json: result.debug,
      item_count: result.rows.length,
      meal_count: result.debug.meal_count,
      entry_count: result.debug.entry_count,
      row_count: result.rows.length,
      normalization_status: "completed",
      extraction_warnings_json: result.debug.extraction_warnings,
      normalization_warnings_json: result.debug.normalization_warnings,
      completed_at: completedAt,
    };

    const { data: run, error: insertError } = await supabase
      .from("diet_assessment_runs")
      .insert(insertPayload)
      .select("*")
      .single();

    if (insertError) {
      console.error("Feil ved lagring av analyse-kjøring:", insertError);
      return NextResponse.json(
        { 
          error: "Klarte ikke å lagre analysen i databasen.", 
          details: insertError.message,
          hint: insertError.hint,
          code: insertError.code
        },
        { status: 500 },
      );
    }

    const summary = buildSummary(String(run.id), result.rows);

    return NextResponse.json({
      run,
      rows: result.rows,
      summary,
      debug: result.debug,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Ukjent feil";
    console.error("Kritisk feil i /api/analysis:", error);

    const { error: logError } = await supabase.from("diet_assessment_runs").insert({
      assessment_id:
        typeof body.assessmentId === "string" && body.assessmentId.trim()
          ? body.assessmentId
          : null,
      patient_id:
        typeof body.patientId === "string" && body.patientId.trim()
          ? body.patientId
          : null,
      owner_user_id: user.id,
      status: "failed",
      model_name: "unknown",
      input_text: typeof body.text === "string" ? body.text : "",
      input_payload: {
        text_length: String(body.text || "").length,
      },
      resolved_rows_json: [],
      summary_snapshot: {},
      debug_json: {},
      error_message: message,
      normalization_status: "failed_extraction",
      extraction_warnings_json: [],
      normalization_warnings_json: [],
      completed_at: new Date().toISOString(),
    });

    if (logError) {
      console.error("Feil ved loggføring av feilet analyse:", logError);
    }

    return NextResponse.json(
      { 
        error: "Klarte ikke å kjøre analysen.", 
        details: message,
        ...(error && typeof error === 'object' && 'code' in error ? { code: error.code } : {})
      },
      { status: 500 },
    );
  }
}
