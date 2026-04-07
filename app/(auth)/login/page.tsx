import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/server";
import { signInWithGoogle, signInWithPassword } from "@/app/(auth)/login/actions";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    redirect("/assessment");
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[radial-gradient(circle_at_top_left,oklch(0.97_0.04_190),transparent_28%),linear-gradient(180deg,oklch(0.99_0.01_200),oklch(0.96_0.015_210))] px-4 py-12">
      <Card className="w-full max-w-md border-white/60 shadow-xl shadow-primary/5">
        <CardHeader>
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-muted-foreground">
            KostKalk
          </p>
          <CardTitle className="text-3xl">Logg inn</CardTitle>
          <CardDescription>
            Bruk Google til vanlig klinikerinnlogging, eller e-post og passord for midlertidig admin-tilgang.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {params.error ? (
            <p className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              {params.error}
            </p>
          ) : null}

          <form action={signInWithGoogle}>
            <Button className="w-full" type="submit" size="lg">
              Fortsett med Google
            </Button>
          </form>

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-card px-2 text-muted-foreground">eller</span>
            </div>
          </div>

          <form action={signInWithPassword} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">E-post</Label>
              <Input id="email" name="email" type="email" placeholder="kliniker@eksempel.no" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Passord</Label>
              <Input id="password" name="password" type="password" required />
            </div>
            <Button className="w-full" variant="secondary" type="submit">
              Logg inn med e-post
            </Button>
          </form>

          <p className="text-sm text-muted-foreground">
            Trenger du å konfigurere miljøet først? Sørg for at Supabase OAuth callback peker til{" "}
            <code className="rounded bg-muted px-1 py-0.5 text-xs">/auth/callback</code>.
          </p>
          <Link className="text-sm font-medium text-primary" href="https://supabase.com/docs/guides/auth/social-login/auth-google" target="_blank">
            Google-oppsett i Supabase
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
