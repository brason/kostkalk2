import Link from "next/link";
import { notFound } from "next/navigation";
import { updatePatient } from "@/app/(app)/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { requireClinician } from "@/lib/auth";
import type { DietAssessmentRecord } from "@/lib/database-types";

export default async function PatientDetailPage({
  params,
}: {
  params: Promise<{ patientId: string }>;
}) {
  const { patientId } = await params;
  const { supabase } = await requireClinician();

  const [{ data: patient }, { data: assessments }] = await Promise.all([
    supabase.from("patients").select("*").eq("id", patientId).maybeSingle(),
    supabase
      .from("diet_assessments")
      .select("*")
      .eq("patient_id", patientId)
      .order("updated_at", { ascending: false }),
  ]);

  if (!patient) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.22em] text-muted-foreground">
            Pasient
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">{patient.label}</h1>
          <p className="mt-2 text-muted-foreground">{patient.patient_code}</p>
        </div>
        <Button asChild>
          <Link href="/assessment">Ny kostvurdering</Link>
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Pasientinformasjon</CardTitle>
            <CardDescription>Oppdater kode, visningsnavn og notater.</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={updatePatient} className="space-y-4">
              <input name="patientId" type="hidden" value={patient.id} />
              <div className="space-y-2">
                <Label htmlFor="patientCode">Pasientkode</Label>
                <Input id="patientCode" name="patientCode" defaultValue={patient.patient_code} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="label">Visningsnavn</Label>
                <Input id="label" name="label" defaultValue={patient.label} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="notes">Notater</Label>
                <Textarea id="notes" name="notes" defaultValue={patient.notes ?? ""} />
              </div>
              <Button type="submit" variant="secondary">Lagre pasient</Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Tidligere kostvurderinger</CardTitle>
            <CardDescription>
              Åpne en tidligere vurdering i arbeidsflaten, eller bruk listen som historikk under oppfølging.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {(assessments as DietAssessmentRecord[] | null)?.length ? (
              (assessments as DietAssessmentRecord[]).map((assessment) => {
                const summary = assessment.summary_snapshot as {
                  analysis?: {
                    rowCount?: number;
                    matchedCount?: number;
                    reviewCount?: number;
                    unresolvedCount?: number;
                  };
                };

                return (
                  <div key={assessment.id} className="rounded-xl border p-4">
                    <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                      <div className="space-y-1">
                        <p className="font-medium">{assessment.title}</p>
                        <p className="text-sm text-muted-foreground">
                          {assessment.input_text.slice(0, 160) || "Ingen tekst lagret."}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Rader: {summary?.analysis?.rowCount ?? 0} · Matchet: {summary?.analysis?.matchedCount ?? 0} · Til kontroll: {summary?.analysis?.reviewCount ?? 0}
                        </p>
                      </div>
                      <Button asChild variant="outline">
                        <Link href={`/assessment?assessmentId=${assessment.id}`}>Åpne i arbeidsflaten</Link>
                      </Button>
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="text-sm text-muted-foreground">
                Ingen kostvurderinger er lagret på denne pasienten ennå.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
