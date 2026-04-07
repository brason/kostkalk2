import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app/app-sidebar";
import { requireClinician } from "@/lib/auth";
import { signOutClinician } from "@/app/(app)/actions";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user } = await requireClinician();

  return (
    <SidebarProvider>
      <AppSidebar user={user} signOutAction={signOutClinician} />
      <SidebarInset className="bg-muted/30">
        <main className="flex flex-1 flex-col gap-4 p-4 md:p-8">
          <div className="w-full space-y-8">
            {children}
          </div>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
