import { useState } from "react";
import { useClerk, useUser } from "@clerk/react";
import {
  useListPortalPolicies,
  useListPolicyDocuments,
  getListPolicyDocumentsQueryKey,
} from "@workspace/api-client-react";
import { format } from "date-fns";
import {
  FileText,
  Download,
  ShieldCheck,
  LogOut,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { coverageLineLabel, documentTypeLabel } from "@/lib/constants";
const affinityLogo = `${import.meta.env.BASE_URL}affinity-logo-navy.png`;

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
const apiUrl = (path: string) => `${basePath}/api${path}`;

function PolicyDocuments({ policyId }: { policyId: number }) {
  const { data: documents } = useListPolicyDocuments(policyId, {
    query: { queryKey: getListPolicyDocumentsQueryKey(policyId) },
  });

  return (
    <div className="mt-4 border-t pt-4">
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-sm font-semibold text-foreground">Documents</h4>
        <a href={apiUrl(`/policies/${policyId}/coi.pdf`)} target="_blank" rel="noreferrer">
          <Button variant="outline" size="sm">
            <ShieldCheck className="w-4 h-4 mr-1" />
            Certificate of Insurance
          </Button>
        </a>
      </div>
      {!documents || documents.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No additional documents available.
        </p>
      ) : (
        <ul className="space-y-2">
          {documents.map((doc) => (
            <li
              key={doc.id}
              className="flex items-center justify-between rounded-md border bg-background px-3 py-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
                <span className="text-sm font-medium truncate">{doc.name}</span>
                <span className="text-xs text-muted-foreground shrink-0">
                  {documentTypeLabel(doc.type)}
                </span>
              </div>
              {doc.objectPath ? (
                <a
                  href={apiUrl(`/policies/${policyId}/documents/${doc.id}/download`)}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0"
                >
                  <Button variant="ghost" size="icon" className="h-8 w-8">
                    <Download className="w-4 h-4" />
                  </Button>
                </a>
              ) : (
                <span className="text-xs text-muted-foreground shrink-0">
                  No file
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function CustomerPortal() {
  const { signOut } = useClerk();
  const { user } = useUser();
  const { data: policies, isLoading } = useListPortalPolicies();
  const [expanded, setExpanded] = useState<number | null>(null);

  const displayName =
    user?.fullName || user?.primaryEmailAddress?.emailAddress || "Account";

  return (
    <div className="min-h-[100dvh] bg-background text-foreground">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-3">
          <img
            src={affinityLogo}
            alt="Affinity Risk"
            className="h-7 w-auto object-contain"
          />
          <div className="flex items-center gap-4">
            <span className="text-sm text-muted-foreground">{displayName}</span>
            <button
              type="button"
              onClick={() => signOut({ redirectUrl: basePath || "/" })}
              className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
            >
              <LogOut className="w-4 h-4" />
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-8">
        <h1 className="text-2xl font-bold tracking-tight">Your Policies</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          View your coverage and download policy documents.
        </p>

        {isLoading ? (
          <p className="mt-8 text-sm text-muted-foreground">Loading policies…</p>
        ) : !policies || policies.length === 0 ? (
          <div className="mt-8 rounded-md border bg-card p-8 text-center">
            <p className="text-sm text-muted-foreground">
              No policies are currently associated with your account. Please
              contact your agent if you believe this is an error.
            </p>
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            {policies.map((policy) => {
              const isOpen = expanded === policy.id;
              return (
                <div
                  key={policy.id}
                  className="rounded-lg border bg-card p-5 shadow-sm"
                >
                  <button
                    type="button"
                    onClick={() => setExpanded(isOpen ? null : policy.id)}
                    className="flex w-full items-start justify-between text-left"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">
                          {coverageLineLabel(policy.type)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          #{policy.policyNumber}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {policy.clientName}
                        {policy.carrier ? ` · ${policy.carrier}` : ""}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {policy.effectiveDate
                          ? format(new Date(policy.effectiveDate), "MMM d, yyyy")
                          : "—"}
                        {" – "}
                        {policy.expirationDate
                          ? format(
                              new Date(policy.expirationDate),
                              "MMM d, yyyy",
                            )
                          : "—"}
                      </p>
                    </div>
                    <ChevronRight
                      className={`mt-1 h-5 w-5 text-muted-foreground transition-transform ${
                        isOpen ? "rotate-90" : ""
                      }`}
                    />
                  </button>
                  {isOpen ? <PolicyDocuments policyId={policy.id} /> : null}
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
