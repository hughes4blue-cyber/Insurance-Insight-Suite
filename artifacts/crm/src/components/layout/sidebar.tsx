import { Link, useLocation } from "wouter";
import { 
  LayoutDashboard, 
  Briefcase, 
  KanbanSquare, 
  Users, 
  FileText, 
  RefreshCcw, 
  Building2,
  Activity,
  ListTodo,
  CalendarDays,
  BarChart3,
  DollarSign,
  Settings,
  ShieldCheck,
  Sparkles,
  LogIn,
  LogOut,
  Mail,
  Menu
} from "lucide-react";
import { useHealthCheck } from "@workspace/api-client-react";
import { useClerk, useUser } from "@clerk/react";
import { useRole, isManagement, isExecutive } from "@/lib/role";
import { setLiveOverride } from "@/lib/live-mode";
import affinityLogo from "@/assets/affinity-logo.png";
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { useState } from "react";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

type Access = "all" | "management" | "executive";

// Uses Clerk hooks, so it must only be mounted inside a ClerkProvider (live mode).
function LiveSidebarFooter({ fallbackName }: { fallbackName?: string | null }) {
  const { signOut } = useClerk();
  const { user } = useUser();
  const displayName =
    user?.fullName ||
    user?.primaryEmailAddress?.emailAddress ||
    fallbackName ||
    "Account";

  return (
    <div className="px-4 pt-3 pb-2">
      <p
        className="text-xs font-medium text-sidebar-foreground truncate"
        title={displayName}
      >
        {displayName}
      </p>
      <button
        type="button"
        onClick={() => {
          // Leaving the live session returns this browser to demo mode.
          setLiveOverride(false);
          signOut({ redirectUrl: basePath || "/" });
        }}
        className="mt-2 flex items-center gap-2 text-xs font-medium text-sidebar-foreground/80 hover:text-sidebar-foreground transition-colors"
      >
        <LogOut className="w-3.5 h-3.5" />
        Log out
      </button>
    </div>
  );
}

// Shown in demo mode: lets a user opt out of demo for their own session and
// sign in with their real account. A full reload re-evaluates the demo/live
// branch with the override flag now set and lands on the sign-in page.
function DemoSidebarFooter() {
  const handleSignIn = () => {
    setLiveOverride(true);
    window.location.assign(`${basePath}/sign-in`);
  };

  return (
    <div className="px-4 pt-3 pb-2">
      <p className="text-xs font-medium text-sidebar-foreground truncate">
        Demo (Executive)
      </p>
      <button
        type="button"
        onClick={handleSignIn}
        className="mt-2 flex items-center gap-2 text-xs font-medium text-sidebar-foreground/80 hover:text-sidebar-foreground transition-colors"
      >
        <LogIn className="w-3.5 h-3.5" />
        Sign in with your account
      </button>
    </div>
  );
}

export function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const [location] = useLocation();
  const { data: health } = useHealthCheck();
  const identity = useRole();

  const allNavItems: { href: string; label: string; icon: typeof LayoutDashboard; access: Access }[] = [
    { href: "/", label: "Executive", icon: LayoutDashboard, access: "management" },
    { href: "/workspace", label: "Workspace", icon: Briefcase, access: "all" },
    { href: "/pipeline", label: "Pipeline", icon: KanbanSquare, access: "all" },
    { href: "/leads", label: "Leads", icon: Users, access: "all" },
    { href: "/insureds", label: "Insureds", icon: FileText, access: "all" },
    { href: "/renewals", label: "Renewals", icon: RefreshCcw, access: "all" },
    { href: "/suspenses", label: "Suspenses", icon: ListTodo, access: "all" },
    { href: "/calendar", label: "Calendar", icon: CalendarDays, access: "all" },
    { href: "/campaigns", label: "Campaigns", icon: Mail, access: "management" },
    { href: "/reports", label: "Reports", icon: BarChart3, access: "all" },
    { href: "/revenue", label: "Revenue", icon: DollarSign, access: "management" },
    { href: "/carriers", label: "Carriers", icon: Building2, access: "all" },
    { href: "/finneas", label: "Finneas", icon: Sparkles, access: "all" },
    { href: "/settings", label: "Settings", icon: Settings, access: "management" },
    { href: "/access", label: "Access", icon: ShieldCheck, access: "management" },
  ];

  const navItems = allNavItems.filter((item) => {
    if (item.access === "all") return true;
    if (item.access === "management") return isManagement(identity);
    return isExecutive(identity);
  });

  return (
    <>
      <div className="p-4 border-b border-sidebar-border h-14 flex items-center shrink-0">
        <img src={affinityLogo} alt="Affinity Risk" className="h-7 w-auto object-contain" />
      </div>
      
      <div className="flex-1 overflow-y-auto py-4">
        <nav className="space-y-1 px-2">
          {navItems.map((item) => {
            const isActive = location === item.href || (item.href !== "/" && location.startsWith(item.href));
            const Icon = item.icon;
            
            return (
              <Link 
                key={item.href} 
                href={item.href}
                onClick={onNavigate}
                className={`relative flex items-center gap-3 px-3 py-2 rounded-md transition-colors text-sm font-medium ${
                  isActive 
                    ? "bg-sidebar-accent text-sidebar-accent-foreground" 
                    : "text-sidebar-foreground/80 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                }`}
              >
                {isActive && (
                  <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-1 rounded-r bg-sidebar-primary" />
                )}
                <Icon className={`w-4 h-4 ${isActive ? "text-sidebar-primary" : ""}`} />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="mt-auto shrink-0 border-t border-sidebar-border">
        {identity.demoMode ? (
          <DemoSidebarFooter />
        ) : (
          <LiveSidebarFooter fallbackName={identity.email} />
        )}
        <div className="px-4 pb-4 flex items-center gap-2 text-xs text-sidebar-foreground/60">
          <Activity className="w-3 h-3" />
          {health?.status === 'ok' ? 'System Online' : 'Connecting...'}
        </div>
      </div>
    </>
  );
}

export function Sidebar() {
  return (
    <div className="hidden md:flex w-64 bg-sidebar text-sidebar-foreground flex-col h-screen border-r border-sidebar-border shrink-0 sticky top-0">
      <SidebarContent />
    </div>
  );
}

export function MobileHeader() {
  const [open, setOpen] = useState(false);
  return (
    <div className="md:hidden sticky top-0 z-40 flex items-center justify-between p-4 border-b border-border bg-background shrink-0 h-14">
      <img src={`${basePath}/affinity-logo-navy.png`} alt="Affinity Risk" className="h-6 w-auto object-contain dark:invert" />
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="-mr-2">
            <Menu className="h-5 w-5" />
            <span className="sr-only">Toggle navigation</span>
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="p-0 w-64 flex flex-col bg-sidebar text-sidebar-foreground border-sidebar-border">
          <SheetTitle className="sr-only">Navigation Menu</SheetTitle>
          <SidebarContent onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </div>
  );
}
