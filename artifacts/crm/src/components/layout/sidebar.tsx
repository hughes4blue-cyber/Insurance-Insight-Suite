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
  Settings
} from "lucide-react";
import { useHealthCheck } from "@workspace/api-client-react";
import affinityLogo from "@/assets/affinity-logo.png";

export function Sidebar() {
  const [location] = useLocation();
  const { data: health } = useHealthCheck();

  const navItems = [
    { href: "/", label: "Executive", icon: LayoutDashboard },
    { href: "/workspace", label: "Workspace", icon: Briefcase },
    { href: "/pipeline", label: "Pipeline", icon: KanbanSquare },
    { href: "/leads", label: "Leads", icon: Users },
    { href: "/policies", label: "Policies", icon: FileText },
    { href: "/renewals", label: "Renewals", icon: RefreshCcw },
    { href: "/suspenses", label: "Suspenses", icon: ListTodo },
    { href: "/calendar", label: "Calendar", icon: CalendarDays },
    { href: "/reports", label: "Reports", icon: BarChart3 },
    { href: "/carriers", label: "Carriers", icon: Building2 },
    { href: "/settings", label: "Settings", icon: Settings },
  ];

  return (
    <div className="w-64 bg-sidebar text-sidebar-foreground flex flex-col h-screen border-r border-sidebar-border shrink-0 sticky top-0">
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
                className={`flex items-center gap-3 px-3 py-2 rounded-md transition-colors text-sm font-medium ${
                  isActive 
                    ? "bg-sidebar-accent text-sidebar-accent-foreground" 
                    : "text-sidebar-foreground/80 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="p-4 border-t border-sidebar-border mt-auto shrink-0 flex items-center gap-2 text-xs text-sidebar-foreground/60">
        <Activity className="w-3 h-3" />
        {health?.status === 'ok' ? 'System Online' : 'Connecting...'}
      </div>
    </div>
  );
}
