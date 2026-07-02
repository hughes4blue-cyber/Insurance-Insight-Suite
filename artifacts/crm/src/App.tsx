import { useEffect, useRef } from "react";
import {
  ClerkProvider,
  SignIn,
  SignUp,
  Show,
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
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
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

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: "clerk",
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: "hsl(221, 83%, 53%)",
    colorForeground: "hsl(222, 47%, 11%)",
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
    footerActionLink: "text-blue-600 hover:text-blue-700",
    footerActionText: "text-slate-500",
    dividerText: "text-slate-400",
    identityPreviewEditButton: "text-blue-600",
    formFieldSuccessText: "text-green-600",
    alertText: "text-slate-700",
    logoBox: "justify-center",
    logoImage: "h-8 w-auto",
    socialButtonsBlockButton: "border border-slate-200 hover:bg-slate-50",
    formButtonPrimary: "bg-blue-600 hover:bg-blue-700 text-white",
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
          src={`${basePath}/logo.svg`}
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

function ProtectedApp() {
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

function AppContent() {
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
      <QueryClientProvider client={queryClient}>
        <ClerkQueryClientCacheInvalidator />
        <TooltipProvider>
          <Switch>
            <Route path="/sign-in/*?" component={SignInPage} />
            <Route path="/sign-up/*?" component={SignUpPage} />
            <Route>
              <>
                <Show when="signed-in">
                  <ProtectedApp />
                </Show>
                <Show when="signed-out">
                  <SignedOutRoutes />
                </Show>
              </>
            </Route>
          </Switch>
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <AppContent />
    </WouterRouter>
  );
}

export default App;
