import { createContext, useContext } from "react";

export type Role = "executive" | "management" | "agent" | "customer";

export interface LinkedClient {
  clientKey: string;
  clientName: string;
}

export interface Identity {
  role: Role;
  demoMode: boolean;
  agentName?: string | null;
  email?: string | null;
  clients?: LinkedClient[];
}

const RoleContext = createContext<Identity | null>(null);

export function RoleProvider({
  value,
  children,
}: {
  value: Identity;
  children: React.ReactNode;
}) {
  return <RoleContext.Provider value={value}>{children}</RoleContext.Provider>;
}

export function useRole(): Identity {
  const ctx = useContext(RoleContext);
  if (!ctx) {
    throw new Error("useRole must be used within a RoleProvider");
  }
  return ctx;
}

export const isManagement = (id: Identity): boolean =>
  id.role === "executive" || id.role === "management";
export const isExecutive = (id: Identity): boolean => id.role === "executive";
export const isAgent = (id: Identity): boolean => id.role === "agent";
export const isCustomer = (id: Identity): boolean => id.role === "customer";
