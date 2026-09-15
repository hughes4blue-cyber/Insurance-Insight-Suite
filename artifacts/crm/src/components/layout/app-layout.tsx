import { Sidebar, MobileHeader } from "@/components/layout/sidebar";
import { DemoBanner } from "@/components/demo-banner";

export function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col min-h-screen bg-background text-foreground">
      <DemoBanner />
      <MobileHeader />
      <div className="flex flex-1 min-h-0">
        <Sidebar />
        <main className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
          {children}
        </main>
      </div>
    </div>
  );
}
