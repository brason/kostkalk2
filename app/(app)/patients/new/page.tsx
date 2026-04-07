import { createPatient } from "@/app/(app)/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export default function NewPatientPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <p className="text-sm font-semibold uppercase tracking-[0.22em] text-muted-foreground">
          Pasientarkiv
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Opprett pasient</h1>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Ny pasient</CardTitle>
          <CardDescription>
            Denne pasienten kan deretter brukes direkte i kostvurderingsarbeidsflaten.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={createPatient} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="patientCode">Pasientkode</Label>
              <Input id="patientCode" name="patientCode" placeholder="P-1001" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="label">Visningsnavn</Label>
              <Input id="label" name="label" placeholder="Pasient 1001" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="notes">Notater</Label>
              <Textarea id="notes" name="notes" placeholder="Relevant bakgrunn eller praktiske merknader." />
            </div>
            <Button type="submit">Opprett pasient</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
