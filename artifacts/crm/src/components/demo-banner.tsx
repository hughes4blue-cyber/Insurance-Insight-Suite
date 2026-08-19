import { useResetDemoData } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useRole } from "@/lib/role";
import { Loader2, RotateCcw } from "lucide-react";

export function DemoBanner() {
  const identity = useRole();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const reset = useResetDemoData();

  if (!identity.demoMode) return null;

  const onReset = () => {
    reset.mutate(undefined, {
      onSuccess: (counts) => {
        queryClient.invalidateQueries();
        toast({
          title: "Demo data reset",
          description: `Loaded ${counts.policies} policies, ${counts.leads} leads, and ${counts.suspenses} renewal to-dos.`,
        });
      },
      onError: () =>
        toast({ title: "Failed to reset demo data", variant: "destructive" }),
    });
  };

  return (
    <div className="flex items-center justify-between gap-4 bg-amber-500 px-4 py-2 text-amber-950">
      <div className="flex items-center gap-2 text-sm font-medium">
        <span className="rounded bg-amber-950/15 px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide">
          Demo
        </span>
        <span>
          Sample environment for your team — feel free to explore. Data can be
          restored anytime.
        </span>
      </div>
      <Button
        size="sm"
        variant="outline"
        className="shrink-0 border-amber-950/30 bg-amber-50/60 text-amber-950 hover:bg-amber-50"
        onClick={onReset}
        disabled={reset.isPending}
      >
        {reset.isPending ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        ) : (
          <RotateCcw className="mr-2 h-4 w-4" />
        )}
        Reset demo data
      </Button>
    </div>
  );
}
