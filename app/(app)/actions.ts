"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireClinician } from "@/lib/auth";

const patientSchema = z.object({
  patientCode: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(120),
  notes: z.string().max(2000).optional().default(""),
});

const assessmentSchema = z.object({
  assessmentId: z.string().trim().optional().default(""),
  patientId: z.string().trim().min(1),
  title: z.string().trim().min(1).max(180),
  inputText: z.string().trim().min(1),
  clinicalNotes: z.string().max(5000).optional().default(""),
  latestRunId: z.string().trim().optional().default(""),
  summarySnapshot: z.string().optional().default("{}"),
});

export async function signOutClinician() {
  const { supabase } = await requireClinician();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function createPatient(formData: FormData) {
  const { supabase, user } = await requireClinician();
  const parsed = patientSchema.parse({
    patientCode: formData.get("patientCode"),
    label: formData.get("label"),
    notes: formData.get("notes"),
  });

  const { data, error } = await supabase
    .from("patients")
    .insert({
      owner_user_id: user.id,
      patient_code: parsed.patientCode,
      label: parsed.label,
      notes: parsed.notes || null,
    })
    .select("id")
    .single();

  if (error) throw error;

  revalidatePath("/patients");
  redirect(`/patients/${data.id}`);
}

export async function updatePatient(formData: FormData) {
  const { supabase } = await requireClinician();
  const patientId = String(formData.get("patientId") || "").trim();
  if (!patientId) {
    throw new Error("Mangler pasient-ID.");
  }

  const parsed = patientSchema.parse({
    patientCode: formData.get("patientCode"),
    label: formData.get("label"),
    notes: formData.get("notes"),
  });

  const { error } = await supabase
    .from("patients")
    .update({
      patient_code: parsed.patientCode,
      label: parsed.label,
      notes: parsed.notes || null,
    })
    .eq("id", patientId);

  if (error) throw error;

  revalidatePath("/patients");
  revalidatePath(`/patients/${patientId}`);
  redirect(`/patients/${patientId}`);
}

export async function saveDietAssessment(formData: FormData) {
  const { supabase, user } = await requireClinician();
  const parsed = assessmentSchema.parse({
    assessmentId: formData.get("assessmentId"),
    patientId: formData.get("patientId"),
    title: formData.get("title"),
    inputText: formData.get("inputText"),
    clinicalNotes: formData.get("clinicalNotes"),
    latestRunId: formData.get("latestRunId"),
    summarySnapshot: formData.get("summarySnapshot"),
  });

  let summarySnapshot: Record<string, unknown> = {};
  try {
    summarySnapshot = JSON.parse(parsed.summarySnapshot) as Record<string, unknown>;
  } catch {
    summarySnapshot = {};
  }

  let assessmentId = parsed.assessmentId || "";

  if (assessmentId) {
    const { error } = await supabase
      .from("diet_assessments")
      .update({
        patient_id: parsed.patientId,
        title: parsed.title,
        input_text: parsed.inputText,
        clinical_notes: parsed.clinicalNotes || null,
        latest_run_id: parsed.latestRunId || null,
        summary_snapshot: summarySnapshot,
      })
      .eq("id", assessmentId);

    if (error) throw error;
  } else {
    const { data, error } = await supabase
      .from("diet_assessments")
      .insert({
        patient_id: parsed.patientId,
        owner_user_id: user.id,
        title: parsed.title,
        input_text: parsed.inputText,
        clinical_notes: parsed.clinicalNotes || null,
        latest_run_id: parsed.latestRunId || null,
        summary_snapshot: summarySnapshot,
      })
      .select("id")
      .single();

    if (error) throw error;
    assessmentId = data.id;
  }

  if (parsed.latestRunId) {
    const { error: runError } = await supabase
      .from("diet_assessment_runs")
      .update({
        assessment_id: assessmentId,
        patient_id: parsed.patientId,
      })
      .eq("id", parsed.latestRunId);

    if (runError) throw runError;
  }

  revalidatePath("/assessment");
  revalidatePath("/patients");
  revalidatePath(`/patients/${parsed.patientId}`);
  redirect(`/assessment?assessmentId=${assessmentId}`);
}
