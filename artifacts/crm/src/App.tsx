import { useEffect, useRef, useState } from "react";
import {
  ClerkProvider,
  SignIn,
  SignUp,
  Show,
  useAuth,
  useClerk,
} from "@clerk/react";
import { publishableKeyFromHost } from "@clerk/react/internal";
import { shadcn } from "@clerk/themes";
import {
  Switch,
  Route,
  Redirect,
  Link,
  useLocation,
  Router as WouterRouter,
} from "wouter";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import {
  useGetDemoStatus,
  useGetIdentity,
  setHeaderGetter,
} from "@workspace/api-client-react";
import {
  isLiveOverride,
  liveOverrideHeaders,
  setLiveOverride,
} from "@/lib/live-mode";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { AppLayout } from "@/components/layout/app-layout";
import { RoleProvider, useRole, isManagement, type Identity } from "@/lib/role";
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
import CampaignsList from "@/pages/campaigns";
import CampaignCreate from "@/pages/campaign-create";
import CampaignDetail from "@/pages/campaign-detail";
import Reports from "@/pages/reports";
import Revenue from "@/pages/revenue";
import Settings from "@/pages/settings";
import Carriers from "@/pages/carriers";
import AccessPage from "@/pages/access";
import CustomerPortal from "@/pages/portal";
import Finneas from "@/pages/finneas";
import NotFound from "@/pages/not-found";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      refetchOnWindowFocus: false,
    },
  },
});

// Attach the per-session live-mode flag to every API request. When a user opts
// out of demo mode, the server requires their real Clerk session instead.
setHeaderGetter(liveOverrideHeaders);

// REQUIRED — copy verbatim. Resolves the key from window.location.hostname so the
// same build serves multiple Clerk custom domains.
const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);

// REQUIRED — copy verbatim. Empty in dev, auto-set in prod. Do NOT gate on env.
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || "/"
    : path;
}

if (!clerkPubKey) {
  throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY in .env file");
}

const DEMO_IDENTITY: Identity = {
  role: "executive",
  demoMode: true,
  agentName: null,
  email: null,
  clients: [],
};

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: "clerk",
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/affinity-logo-navy.png`,
  },
  variables: {
    colorPrimary: "hsl(210, 73%, 17%)",
    colorForeground: "hsl(210, 45%, 12%)",
    colorMutedForeground: "hsl(215, 16%, 47%)",
    colorDanger: "hsl(0, 84%, 60%)",
    colorBackground: "hsl(0, 0%, 100%)",
    colorInput: "hsl(0, 0%, 100%)",
    colorInputForeground: "hsl(222, 47%, 11%)",
    colorNeutral: "hsl(214, 32%, 91%)",
    fontFamily: "'Inter', sans-serif",
    borderRadius: "0.5rem",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "bg-white rounded-2xl w-[440px] max-w-full overflow-hidden shadow-xl border border-slate-200",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: "text-slate-900",
    headerSubtitle: "text-slate-500",
    socialButtonsBlockButtonText: "text-slate-700",
    formFieldLabel: "text-slate-700",
    footerActionLink: "text-primary hover:opacity-80",
    footerActionText: "text-slate-500",
    dividerText: "text-slate-400",
    identityPreviewEditButton: "text-primary",
    formFieldSuccessText: "text-green-600",
    alertText: "text-slate-700",
    logoBox: "justify-center",
    logoImage: "h-8 w-auto",
    socialButtonsBlockButton: "border border-slate-200 hover:bg-slate-50",
    formButtonPrimary: "bg-primary hover:opacity-90 text-primary-foreground",
    formFieldInput: "border border-slate-200 bg-white text-slate-900",
    footerAction: "text-slate-500",
    dividerLine: "bg-slate-200",
    alert: "border border-slate-200",
    otpCodeFieldInput: "border border-slate-200 text-slate-900",
    formFieldRow: "",
    main: "",
  },
};

function SignInPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4">
      <SignIn
        routing="path"
        path={`${basePath}/sign-in`}
        signUpUrl={`${basePath}/sign-up`}
      />
    </div>
  );
}

function SignUpPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4">
      <SignUp
        routing="path"
        path={`${basePath}/sign-up`}
        signInUrl={`${basePath}/sign-in`}
      />
    </div>
  );
}

function Landing() {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-background px-6 text-center">
      <div className="max-w-xl">
        <img
          src={`${basePath}/affinity-logo-navy.png`}
          alt="Affinity Risk"
          className="mx-auto mb-8 h-12 w-auto"
        />
        <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
          Affinity Risk CRM
        </h1>
        <p className="mt-4 text-base text-muted-foreground">
          Secure lead-to-policy management for your insurance agency. Sign in to
          access your book of business.
        </p>
        <div className="mt-8 flex items-center justify-center gap-3">
          <Link href="/sign-in">
            <Button size="lg">Sign In</Button>
          </Link>
          <Link href="/sign-up">
            <Button size="lg" variant="outline">
              Create Account
            </Button>
          </Link>
        </div>
        <p className="mt-10 text-xs text-muted-foreground">
          Protected by authentication. Client data is only accessible to
          authorized users.
        </p>
      </div>
    </div>
  );
}

function Splash() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background">
      <img
        src={`${basePath}/affinity-logo-navy.png`}
        alt="Affinity Risk"
        className="h-10 w-auto animate-pulse opacity-70"
      />
    </div>
  );
}

// Clears the query cache when the signed-in user changes so no data leaks
// between accounts.
function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const qc = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (
        prevUserIdRef.current !== undefined &&
        prevUserIdRef.current !== userId
      ) {
        qc.clear();
      }
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, qc]);

  return null;
}

// Staff CRM. Routes are gated by role: agents are redirected away from
// management-only screens (executive dashboard, settings, access).
function StaffApp() {
  const identity = useRole();
  const management = isManagement(identity);

  return (
    <AppLayout>
      <Switch>
        <Route path="/">
          {management ? <ExecutiveDashboard /> : <Redirect to="/workspace" />}
        </Route>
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
        <Route path="/campaigns">
          {management ? <CampaignsList /> : <Redirect to="/workspace" />}
        </Route>
        <Route path="/campaigns/new">
          {management ? <CampaignCreate /> : <Redirect to="/workspace" />}
        </Route>
        <Route path="/campaigns/:id">
          {management ? <CampaignDetail /> : <Redirect to="/workspace" />}
        </Route>
        <Route path="/reports" component={Reports} />
        <Route path="/revenue">
          {management ? <Revenue /> : <Redirect to="/workspace" />}
        </Route>
        <Route path="/carriers" component={Carriers} />
        <Route path="/finneas" component={Finneas} />
        <Route path="/settings">
          {management ? <Settings /> : <Redirect to="/workspace" />}
        </Route>
        <Route path="/access">
          {management ? <AccessPage /> : <Redirect to="/workspace" />}
        </Route>
        <Route component={NotFound} />
      </Switch>
    </AppLayout>
  );
}

// Signed-in live-mode router: resolves the caller's identity, then renders the
// staff CRM or the customer portal accordingly.
function AuthedApp() {
  const { data: identity, isLoading, isError } = useGetIdentity();

  if (isLoading) return <Splash />;
  if (isError || !identity) return <SignedOutRoutes />;

  const resolved: Identity = {
    role: identity.role,
    demoMode: identity.demoMode,
    agentName: identity.agentName ?? null,
    email: identity.email ?? null,
    clients: identity.clients ?? [],
  };

  if (resolved.role === "customer") {
    return (
      <RoleProvider value={resolved}>
        <CustomerPortal />
      </RoleProvider>
    );
  }

  return (
    <RoleProvider value={resolved}>
      <StaffApp />
    </RoleProvider>
  );
}

function SignedOutRoutes() {
  return (
    <Switch>
      <Route path="/" component={Landing} />
      <Route>
        <Redirect to="/" />
      </Route>
    </Switch>
  );
}

// Demo mode (dev): no login required, full-access executive identity.
function DemoApp() {
  return (
    <RoleProvider value={DEMO_IDENTITY}>
      <StaffApp />
    </RoleProvider>
  );
}

// Live mode: Clerk session gating with role-based routing. ClerkProvider is
// always mounted (see AppRoot); this component only decides whether a session
// is required and routes signed-in/out accordingly.
function LiveApp() {
  return (
    <Switch>
      <Route path="/sign-in/*?" component={SignInPage} />
      <Route path="/sign-up/*?" component={SignUpPage} />
      <Route>
        <>
          <Show when="signed-in">
            <AuthedApp />
          </Show>
          <Show when="signed-out">
            <SignedOutRoutes />
          </Show>
        </>
      </Route>
    </Switch>
  );
}

function AppContent() {
  const { data: demoStatus, isLoading } = useGetDemoStatus();
  const { isLoaded: isAuthLoaded, isSignedIn } = useAuth();
  const qc = useQueryClient();
  const [liveSessionReady, setLiveSessionReady] = useState(isLiveOverride);

  useEffect(() => {
    if (!isAuthLoaded) return;

    const hasOverride = isLiveOverride();
    if (isSignedIn && !hasOverride) {
      // A user may have signed in through a parent/combined app instead of the
      // demo sidebar. Promote that existing Clerk session to live mode before
      // mounting API consumers, and discard any demo responses already cached.
      setLiveOverride(true);
      qc.clear();
      setLiveSessionReady(true);
      return;
    }

    setLiveSessionReady(hasOverride);
  }, [isAuthLoaded, isSignedIn, qc]);

  if (
    isLoading ||
    !isAuthLoaded ||
    (isSignedIn && !liveSessionReady)
  ) {
    return <Splash />;
  }

  // Signed-out visitors stay in the public demo. Any valid Clerk session
  // automatically receives live identity/data, including sessions established
  // by the combined Tow Hub rather than this CRM's own sign-in button.
  const useDemo = demoStatus?.demoMode && !liveSessionReady;
  return useDemo ? <DemoApp /> : <LiveApp />;
}

// ClerkProvider is mounted in ALL modes (no NODE_ENV/demo gating on the provider
// itself, per the project auth constraint). Demo mode simply does not require a
// session; live mode gates on it. Because the provider is always present, shared
// components may safely use Clerk hooks in any mode.
function AppRoot() {
  const [, setLocation] = useLocation();

  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: {
          start: {
            title: "Welcome back",
            subtitle: "Sign in to access your agency workspace",
          },
        },
        signUp: {
          start: {
            title: "Create your account",
            subtitle: "Get started with Affinity Risk",
          },
        },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <ClerkQueryClientCacheInvalidator />
      <AppContent />
    </ClerkProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <AppRoot />
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </WouterRouter>
  );
}

export default App;
