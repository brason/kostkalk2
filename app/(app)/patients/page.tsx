import Link from "next/link";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { requireClinician } from "@/lib/auth";
import type { PatientRecord } from "@/lib/database-types";

export default async function PatientsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const params = await searchParams;
  const query = (params.q ?? "").trim();
  const { supabase } = await requireClinician();

  let request = supabase
    .from("patients")
    .select("*")
    .order("updated_at", { ascending: false });

  if (query) {
    request = request.or(`patient_code.ilike.%${query}%,label.ilike.%${query}%`);
  }

  const { data: patients } = await request;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.22em] text-muted-foreground">
            Pasientarkiv
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Pasienter</h1>
          <p className="mt-2 max-w-3xl text-muted-foreground">
            Opprett og vedlikehold pasienter, og åpne tidligere kostvurderinger direkte fra pasientsiden.
          </p>
        </div>
        <Button asChild>
          <Link href="/patients/new">
            <Plus className="size-4" />
            Opprett pasient
          </Link>
        </Button>
      </div>

      <form className="max-w-md">
        <Input defaultValue={query} name="q" placeholder="Søk på pasientkode eller navn" />
      </form>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {(patients as PatientRecord[] | null)?.map((patient) => (
          <Card key={patient.id}>
            <CardHeader>
              <CardTitle>{patient.label}</CardTitle>
              <CardDescription>{patient.patient_code}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="min-h-12 text-sm text-muted-foreground">
                {patient.notes || "Ingen notater ennå."}
              </p>
              <Button asChild variant="secondary">
                <Link href={`/patients/${patient.id}`}>Åpne pasient</Link>
              </Button>
            </CardContent>
          </Card>
        )) ?? null}
      </div>
    </div>
  );
}
