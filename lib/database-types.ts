import type {
  DietAnalysisExtractionPayload,
  DietAnalysisResolvedRow,
  DietAnalysisDebug,
  DietAnalysisSummary,
} from "@/lib/diet-analysis-types";

export type ProfileRecord = {
  id: string;
  email: string | null;
  display_name: string | null;
  created_at: string;
  updated_at: string;
};

export type PatientRecord = {
  id: string;
  owner_user_id: string;
  patient_code: string;
  label: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type DietAssessmentRecord = {
  id: string;
  patient_id: string;
  owner_user_id: string;
  title: string;
  input_text: string;
  clinical_notes: string | null;
  latest_run_id: string | null;
  summary_snapshot: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type DietAssessmentRunStatus =
  | "running"
  | "completed"
  | "failed";

export type DietAssessmentRunRecord = {
  id: string;
  assessment_id: string | null;
  patient_id: string | null;
  owner_user_id: string;
  status: DietAssessmentRunStatus;
  model_name: string;
  input_payload: Record<string, unknown>;
  raw_extraction_json: DietAnalysisExtractionPayload | null;
  resolved_rows_json: DietAnalysisResolvedRow[];
  summary_snapshot: DietAnalysisSummary | Record<string, unknown>;
  debug_json: DietAnalysisDebug | Record<string, unknown>;
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
  updated_at: string;
};
