import { useState } from "react";
import {
  useListStaff,
  useSetStaffRole,
  useListCustomerLinks,
  useCreateCustomerLink,
  useDeleteCustomerLink,
  useUpdateCustomerLinkEmail,
  useResendCustomerLink,
  getListStaffQueryKey,
  getListCustomerLinksQueryKey,
} from "@workspace/api-client-react";
import { format } from "date-fns";
import {
  Loader2,
  Trash2,
  UserPlus,
  ShieldCheck,
  Pencil,
  Send,
  Check,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { useRole, isExecutive } from "@/lib/role";

const STAFF_ROLES = [
  { value: "executive", label: "Executive" },
  { value: "management", label: "Management" },
  { value: "agent", label: "Agent" },
] as const;

function StaffRoles() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const executive = isExecutive(useRole());
  // Only executives may grant the executive role (enforced server-side too).
  const assignableRoles = executive
    ? STAFF_ROLES
    : STAFF_ROLES.filter((r) => r.value !== "executive");
  const { data: staff, isLoading } = useListStaff({
    query: { queryKey: getListStaffQueryKey() },
  });
  const setRole = useSetStaffRole();

  const [drafts, setDrafts] = useState<
    Record<string, { role: string; agentName: string }>
  >({});

  const draftFor = (
    userId: string,
    role: string,
    agentName: string | null | undefined,
  ) => drafts[userId] ?? { role, agentName: agentName ?? "" };

  const onSave = (userId: string) => {
    const draft = drafts[userId];
    if (!draft) return;
    setRole.mutate(
      {
        userId,
        data: {
          role: draft.role as "executive" | "management" | "agent",
          agentName: draft.agentName.trim() || null,
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListStaffQueryKey() });
          setDrafts((d) => {
            const next = { ...d };
            delete next[userId];
            return next;
          });
          toast({ title: "Role updated" });
        },
        onError: () =>
          toast({ title: "Failed to update role", variant: "destructive" }),
      },
    );
  };

  return (
    <section>
      <div className="flex items-center gap-2 mb-1">
        <ShieldCheck className="w-5 h-5 text-primary" />
        <h2 className="text-lg font-semibold">Staff Roles</h2>
      </div>
      <p className="text-sm text-muted-foreground mb-4">
        Assign roles to agency staff. Agents are limited to their own book of
        business; management and executives see the full agency.
      </p>
      <div className="bg-card rounded-md border">
        {isLoading ? (
          <div className="p-4 text-sm text-muted-foreground">Loading…</div>
        ) : !staff || staff.length === 0 ? (
          <div className="p-4 text-sm text-muted-foreground">
            No staff members found.
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Agent Name</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {staff.map((member) => {
                const draft = draftFor(
                  member.userId,
                  member.role,
                  member.agentName,
                );
                const dirty = !!drafts[member.userId];
                const name =
                  [member.firstName, member.lastName]
                    .filter(Boolean)
                    .join(" ") || "—";
                return (
                  <TableRow key={member.userId}>
                    <TableCell className="font-medium">{name}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {member.email || "—"}
                    </TableCell>
                    <TableCell>
                      <Select
                        value={draft.role}
                        onValueChange={(role) =>
                          setDrafts((d) => ({
                            ...d,
                            [member.userId]: { ...draft, role },
                          }))
                        }
                      >
                        <SelectTrigger className="w-36">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {assignableRoles.map((r) => (
                            <SelectItem key={r.value} value={r.value}>
                              {r.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell>
                      <Input
                        className="w-44"
                        placeholder="e.g. Jane Smith"
                        value={draft.agentName}
                        onChange={(e) =>
                          setDrafts((d) => ({
                            ...d,
                            [member.userId]: {
                              ...draft,
                              agentName: e.target.value,
                            },
                          }))
                        }
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        disabled={!dirty || setRole.isPending}
                        onClick={() => onSave(member.userId)}
                      >
                        {setRole.isPending ? (
                          <Loader2 className="w-4 h-4 mr-1 animate-spin" />
                        ) : null}
                        Save
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>
    </section>
  );
}

function CustomerAccess() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: links, isLoading } = useListCustomerLinks({
    query: { queryKey: getListCustomerLinksQueryKey() },
  });
  const createLink = useCreateCustomerLink();
  const deleteLink = useDeleteCustomerLink();
  const updateEmail = useUpdateCustomerLinkEmail();
  const resendLink = useResendCustomerLink();

  const [email, setEmail] = useState("");
  const [clientName, setClientName] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editEmail, setEditEmail] = useState("");

  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: getListCustomerLinksQueryKey(),
    });

  const startEdit = (id: number, currentEmail: string | null | undefined) => {
    setEditingId(id);
    setEditEmail(currentEmail ?? "");
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditEmail("");
  };

  const onSaveEmail = (id: number) => {
    const next = editEmail.trim();
    if (!next) return;
    updateEmail.mutate(
      { id, data: { email: next } },
      {
        onSuccess: (link) => {
          refresh();
          cancelEdit();
          toast({
            title:
              link.status === "active"
                ? "Email updated — access granted"
                : "Email updated",
          });
        },
        onError: () =>
          toast({ title: "Failed to update email", variant: "destructive" }),
      },
    );
  };

  const onResend = (id: number) => {
    resendLink.mutate(
      { id },
      {
        onSuccess: (link) => {
          refresh();
          toast({
            title:
              link.status === "active"
                ? "Access granted"
                : "Invitation resent",
          });
        },
        onError: () =>
          toast({ title: "Failed to resend invite", variant: "destructive" }),
      },
    );
  };

  const onGrant = () => {
    if (!email.trim() || !clientName.trim()) return;
    createLink.mutate(
      {
        data: {
          email: email.trim(),
          clientName: clientName.trim(),
        },
      },
      {
        onSuccess: (link) => {
          queryClient.invalidateQueries({
            queryKey: getListCustomerLinksQueryKey(),
          });
          setEmail("");
          setClientName("");
          if (link.status === "active") {
            toast({ title: "Access granted" });
          } else if (link.inviteEmailStatus === "failed") {
            toast({
              title: "Invite saved, but email couldn't be sent",
              description:
                "The invite is recorded and will apply when they sign up, but the invitation email failed to send. Notify the customer manually, or check the Microsoft account connection.",
              variant: "destructive",
            });
          } else {
            toast({
              title: "Invitation sent",
              description:
                "We emailed them a sign-up link. Access applies automatically once they sign up with this email.",
            });
          }
        },
        onError: () =>
          toast({ title: "Failed to grant access", variant: "destructive" }),
      },
    );
  };

  const onRevoke = (id: number) => {
    if (!confirm("Revoke this customer's access?")) return;
    deleteLink.mutate(
      { id },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({
            queryKey: getListCustomerLinksQueryKey(),
          });
          toast({ title: "Access revoked" });
        },
        onError: () =>
          toast({ title: "Failed to revoke access", variant: "destructive" }),
      },
    );
  };

  return (
    <section className="mt-10">
      <div className="flex items-center gap-2 mb-1">
        <UserPlus className="w-5 h-5 text-primary" />
        <h2 className="text-lg font-semibold">Customer Access</h2>
      </div>
      <p className="text-sm text-muted-foreground mb-4">
        Grant an insured login access to their policies. Enter the customer's
        email and the exact client name on their policies. If they already have
        an account, access is granted right away; otherwise we email them a
        sign-up link, and access applies automatically the first time they sign
        up with that email.
      </p>

      <div className="bg-card rounded-md border p-4 mb-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div>
            <label className="text-sm font-medium">Email</label>
            <Input
              className="mt-1"
              type="email"
              placeholder="customer@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div>
            <label className="text-sm font-medium">Client Name</label>
            <Input
              className="mt-1"
              placeholder="Exact name on policy"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
            />
          </div>
          <Button
            onClick={onGrant}
            disabled={
              !email.trim() || !clientName.trim() || createLink.isPending
            }
          >
            {createLink.isPending ? (
              <Loader2 className="w-4 h-4 mr-1 animate-spin" />
            ) : null}
            Invite
          </Button>
        </div>
      </div>

      <div className="bg-card rounded-md border">
        {isLoading ? (
          <div className="p-4 text-sm text-muted-foreground">Loading…</div>
        ) : !links || links.length === 0 ? (
          <div className="p-4 text-sm text-muted-foreground">
            No customer access grants yet.
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Client Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Granted</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {links.map((link) => (
                <TableRow key={link.id}>
                  <TableCell className="font-medium">
                    {link.clientName}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {editingId === link.id ? (
                      <Input
                        className="h-8 w-56"
                        type="email"
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") onSaveEmail(link.id);
                          if (e.key === "Escape") cancelEdit();
                        }}
                        autoFocus
                      />
                    ) : (
                      link.email || "—"
                    )}
                  </TableCell>
                  <TableCell>
                    <span
                      className={
                        link.status === "active"
                          ? "inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary"
                          : "inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground"
                      }
                    >
                      {link.status === "active" ? "Active" : "Pending"}
                    </span>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    <div>{format(new Date(link.createdAt), "MMM d, yyyy")}</div>
                    {link.status === "pending" && (
                      <div className="text-xs">
                        {link.lastSentAt
                          ? `Invite last sent ${format(
                              new Date(link.lastSentAt),
                              "MMM d, yyyy h:mm a",
                            )}`
                          : "Invite not yet sent"}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {editingId === link.id ? (
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => onSaveEmail(link.id)}
                          disabled={!editEmail.trim() || updateEmail.isPending}
                          className="h-8 w-8 text-primary hover:text-primary"
                          title="Save email"
                        >
                          {updateEmail.isPending ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Check className="w-4 h-4" />
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={cancelEdit}
                          className="h-8 w-8"
                          title="Cancel"
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-end gap-1">
                        {link.status === "pending" && (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => onResend(link.id)}
                              disabled={resendLink.isPending}
                              className="h-8 w-8"
                              title="Resend invite"
                            >
                              {resendLink.isPending ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Send className="w-4 h-4" />
                              )}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => startEdit(link.id, link.email)}
                              className="h-8 w-8"
                              title="Edit email"
                            >
                              <Pencil className="w-4 h-4" />
                            </Button>
                          </>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => onRevoke(link.id)}
                          className="h-8 w-8 text-destructive hover:text-destructive"
                          title="Revoke access"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </section>
  );
}

export default function AccessPage() {
  return (
    <div className="p-6 max-w-5xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight">Access Management</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Manage staff roles and customer portal access.
        </p>
      </div>
      <StaffRoles />
      <CustomerAccess />
    </div>
  );
}
