"use client";

import Link from "next/link";
import { useState } from "react";
import { Loader2, Plus, Save } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { AnalysisResults } from "@/components/app/analysis-results";
import type { PatientRecord, DietAssessmentRecord } from "@/lib/database-types";
import type { DietAnalysisResponse } from "@/lib/diet-analysis-types";

export function AssessmentWorkspace({
  patients,
  initialAssessment,
  initialResponse,
  saveAssessmentAction,
}: {
  patients: PatientRecord[];
  initialAssessment: DietAssessmentRecord | null;
  initialResponse: DietAnalysisResponse | null;
  saveAssessmentAction: (formData: FormData) => Promise<void>;
}) {
  const [patientId, setPatientId] = useState(
    initialAssessment?.patient_id ?? patients[0]?.id ?? "",
  );
  const [title, setTitle] = useState(initialAssessment?.title ?? "Kostvurdering");
  const [inputText, setInputText] = useState(initialAssessment?.input_text ?? "");
  const [clinicalNotes, setClinicalNotes] = useState(initialAssessment?.clinical_notes ?? "");
  const [response, setResponse] = useState<DietAnalysisResponse | null>(initialResponse);
  const [error, setError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  if (patients.length === 0) {
    return (
      <Card className="shadow-sm">
        <CardHeader className="border-b">
          <CardTitle>Opprett første pasient</CardTitle>
          <CardDescription>
            Kostvurderingen må kobles til en pasient før du kan lagre og følge opp vurderingene.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link href="/patients/new">
              <Plus className="size-4" />
              Opprett pasient
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  async function analyze() {
    setIsAnalyzing(true);
    setError(null);

    try {
      const result = await fetch("/api/analysis", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text: inputText,
          patientId,
          assessmentId: initialAssessment?.id ?? null,
        }),
      });

      const payload = (await result.json()) as
        | DietAnalysisResponse
        | { error?: string; details?: string };

      if (!result.ok || !("run" in payload)) {
        throw new Error(
          payload && "error" in payload && payload.error
            ? `${payload.error}${payload.details ? ` ${payload.details}` : ""}`
            : "Ukjent analysefeil",
        );
      }

      setResponse(payload);
    } catch (fetchError) {
      setError(fetchError instanceof Error ? fetchError.message : "Ukjent analysefeil");
    } finally {
      setIsAnalyzing(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card className="shadow-sm">
        <CardHeader className="border-b">
          <CardTitle>Kostvurdering</CardTitle>
          <CardDescription>
            Skriv under intervjuet, kjør analysen fortløpende, og lagre vurderingen når du er ferdig.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6 pt-6">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(18rem,0.85fr)]">
            <div className="space-y-2">
              <Label htmlFor="assessment-title">Tittel</Label>
              <Input
                id="assessment-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Ny konsultasjon"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="assessment-patient">Pasient</Label>
              <div className="flex gap-2">
                <Select value={patientId} onValueChange={setPatientId}>
                  <SelectTrigger
                    id="assessment-patient"
                    className="h-10 w-full bg-background"
                    aria-label="Pasient"
                  >
                    <SelectValue placeholder="Velg pasient" />
                  </SelectTrigger>
                  <SelectContent>
                    {patients.map((patient) => (
                      <SelectItem key={patient.id} value={patient.id}>
                        {patient.patient_code} - {patient.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button asChild variant="outline">
                  <Link href="/patients/new">
                    <Plus className="size-4" />
                    Ny
                  </Link>
                </Button>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="assessment-input">Intervjunotat</Label>
            <Textarea
              id="assessment-input"
              value={inputText}
              onChange={(event) => setInputText(event.target.value)}
              placeholder="Frokost: 2 skiver grovbrød med ost..."
              className="min-h-52"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="assessment-notes">Kliniske notater</Label>
            <Textarea
              id="assessment-notes"
              value={clinicalNotes}
              onChange={(event) => setClinicalNotes(event.target.value)}
              placeholder="Observasjoner, usikkerheter, ting som bør følges opp senere."
              className="min-h-28"
            />
          </div>

          <div className="flex flex-wrap gap-3">
            <Button onClick={() => void analyze()} disabled={isAnalyzing || !inputText.trim()}>
              {isAnalyzing ? <Loader2 className="size-4 animate-spin" /> : null}
              {isAnalyzing ? "Analyserer..." : "Analyser kostvurdering"}
            </Button>
            <Button asChild variant="outline">
              <Link href="/patients">Administrer pasienter</Link>
            </Button>
          </div>
        </CardContent>
        <CardFooter className="justify-end">
          <form action={saveAssessmentAction}>
            <input name="assessmentId" type="hidden" value={initialAssessment?.id ?? ""} />
            <input name="patientId" type="hidden" value={patientId} />
            <input name="title" type="hidden" value={title} />
            <input name="inputText" type="hidden" value={inputText} />
            <input name="clinicalNotes" type="hidden" value={clinicalNotes} />
            <input name="latestRunId" type="hidden" value={response?.run.id ?? ""} />
            <input
              name="summarySnapshot"
              type="hidden"
              value={JSON.stringify(
                response
                  ? {
                      analysis: response.summary,
                      display: {
                        estimated: summarizeRowsForHidden(response),
                      },
                    }
                  : {},
              )}
            />
            <Button type="submit" variant="secondary" disabled={!patientId || !title.trim() || !inputText.trim()}>
              <Save className="size-4" />
              Lagre vurdering
            </Button>
          </form>
        </CardFooter>
      </Card>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Analysen feilet</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {response ? <AnalysisResults response={response} /> : null}
    </div>
  );
}

function summarizeRowsForHidden(response: DietAnalysisResponse) {
  return {
    rowCount: response.summary.row_count,
    matchedCount: response.summary.matched_count,
    reviewCount: response.summary.review_count,
    unresolvedCount: response.summary.unresolved_count,
  };
}
