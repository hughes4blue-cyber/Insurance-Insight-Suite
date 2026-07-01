import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppLayout } from "@/components/layout/app-layout";
import ExecutiveDashboard from "@/pages/executive-dashboard";
import EmployeeDashboard from "@/pages/employee-dashboard";
import Pipeline from "@/pages/pipeline";
import LeadsList from "@/pages/leads";
import LeadDetail from "@/pages/lead-detail";
import InsuredsList from "@/pages/insureds";
import InsuredDetail from "@/pages/insured-detail";
import PolicyDetail from "@/pages/policy-detail";
import Renewals from "@/pages/renewals";
import Suspenses from "@/pages/suspenses";
import CalendarPage from "@/pages/calendar";
import Reports from "@/pages/reports";
import Settings from "@/pages/settings";
import Carriers from "@/pages/carriers";
import NotFound from "@/pages/not-found";

const queryClient = new QueryClient();

function Router() {
  return (
    <AppLayout>
      <Switch>
        <Route path="/" component={ExecutiveDashboard} />
        <Route path="/workspace" component={EmployeeDashboard} />
        <Route path="/pipeline" component={Pipeline} />
        <Route path="/leads" component={LeadsList} />
        <Route path="/leads/:id" component={LeadDetail} />
        <Route path="/insureds" component={InsuredsList} />
        <Route path="/insureds/:name" component={InsuredDetail} />
        <Route path="/policies" component={InsuredsList} />
        <Route path="/policies/:id" component={PolicyDetail} />
        <Route path="/renewals" component={Renewals} />
        <Route path="/suspenses" component={Suspenses} />
        <Route path="/calendar" component={CalendarPage} />
        <Route path="/reports" component={Reports} />
        <Route path="/carriers" component={Carriers} />
        <Route path="/settings" component={Settings} />
        <Route component={NotFound} />
      </Switch>
    </AppLayout>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
