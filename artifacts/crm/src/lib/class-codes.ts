export interface ClassCode {
  code: string;
  title: string;
  description: string;
}

export const CLASS_CODES: ClassCode[] = [
  {
    code: "7225",
    title: "Automobile towing & drivers",
    description:
      "Tow-truck operations, including drivers and roadside assistance staff.",
  },
  {
    code: "7219",
    title: "Trucking, NOC, all employees & drivers",
    description: "General trucking/haul operations where towing is incidental.",
  },
  {
    code: "8380",
    title: "Automobile service or repair center & drivers",
    description:
      "General auto repair/garage shops, including mechanics and shop drivers.",
  },
  {
    code: "8387",
    title: "Automobile or automobile truck service station",
    description: "Gas/service stations with auto service and minor repairs.",
  },
  {
    code: "8389",
    title:
      "Automobile or automobile truck repair shops or garages - no retail gas sales",
    description: "Stand-alone auto repair garages without fuel sales.",
  },
  {
    code: "8397",
    title: "Automobile or automobile truck transmission repair and rebuild",
    description: "Shops specializing in transmission repair and rebuilding.",
  },
  {
    code: "8388",
    title: "Tire dealers, wholesale or retail",
    description:
      "Tire sales and installation operations, including mounting and balancing.",
  },
  {
    code: "8393",
    title: "Automobile - body repair & drivers",
    description:
      "Collision/body shops performing structural and cosmetic repairs, plus shop drivers.",
  },
];

export const CLASS_CODE_MAP: Record<string, ClassCode> = Object.fromEntries(
  CLASS_CODES.map((c) => [c.code, c]),
);

export function classCodeLabel(code: string | null | undefined): string {
  if (!code) return "";
  const match = CLASS_CODE_MAP[code];
  return match ? `${match.code} - ${match.title}` : code;
}
