import { useEffect, useState } from "react";
import {
  useGetColorSettings,
  useUpdateColorSettings,
  getGetColorSettingsQueryKey,
  getGetRenewalReportQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Save } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { TONE_STYLES } from "@/lib/suspense";

export default function Settings() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data, isLoading } = useGetColorSettings();
  const update = useUpdateColorSettings();

  const [redDays, setRedDays] = useState(3);
  const [yellowDays, setYellowDays] = useState(10);

  useEffect(() => {
    if (data) {
      setRedDays(data.redDays);
      setYellowDays(data.yellowDays);
    }
  }, [data]);

  const handleSave = () => {
    if (redDays > yellowDays) {
      toast({
        title: "Invalid thresholds",
        description: "Red threshold must be less than or equal to yellow.",
        variant: "destructive",
      });
      return;
    }
    update.mutate(
      { data: { redDays, yellowDays } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({
            queryKey: getGetColorSettingsQueryKey(),
          });
          queryClient.invalidateQueries({
            queryKey: getGetRenewalReportQueryKey(),
          });
          toast({ title: "Color settings saved" });
        },
        onError: () =>
          toast({ title: "Failed to save settings", variant: "destructive" }),
      },
    );
  };

  return (
    <div className="flex-1 p-8 max-w-3xl mx-auto w-full bg-muted/20">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
        <p className="text-muted-foreground mt-2">
          Adjust the day thresholds that color-code suspense urgency across the
          list and calendar.
        </p>
      </div>

      {isLoading ? (
        <div className="flex justify-center p-12">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Color-code thresholds</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span className={`h-3 w-3 rounded-full ${TONE_STYLES.red.dot}`} />
                <label className="text-sm font-medium">
                  Red — priority / overdue
                </label>
              </div>
              <p className="text-xs text-muted-foreground">
                Suspenses due within this many days (or already overdue) show
                red.
              </p>
              <Input
                type="number"
                min={0}
                value={redDays}
                onChange={(e) => setRedDays(parseInt(e.target.value, 10) || 0)}
                className="w-32"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span
                  className={`h-3 w-3 rounded-full ${TONE_STYLES.yellow.dot}`}
                />
                <label className="text-sm font-medium">Yellow — due soon</label>
              </div>
              <p className="text-xs text-muted-foreground">
                Suspenses due within this many days show yellow. Anything
                further out shows green.
              </p>
              <Input
                type="number"
                min={0}
                value={yellowDays}
                onChange={(e) =>
                  setYellowDays(parseInt(e.target.value, 10) || 0)
                }
                className="w-32"
              />
            </div>

            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className={`h-3 w-3 rounded-full ${TONE_STYLES.green.dot}`} />
              Green — upcoming (more than {yellowDays} days out)
            </div>

            <Button onClick={handleSave} disabled={update.isPending}>
              {update.isPending ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Save className="w-4 h-4 mr-2" />
              )}
              Save Settings
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
