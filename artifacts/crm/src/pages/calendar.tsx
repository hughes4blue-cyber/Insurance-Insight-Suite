import { useMemo, useState } from "react";
import {
  useListSuspenses,
  useGetColorSettings,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Loader2, ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "wouter";
import {
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  addDays,
  addMonths,
  format,
  isSameMonth,
  isSameDay,
} from "date-fns";
import { SUSPENSE_MILESTONE_LABELS } from "@/lib/constants";
import { suspenseTone, TONE_STYLES } from "@/lib/suspense";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function CalendarPage() {
  const [cursor, setCursor] = useState(new Date());
  const { data: settings } = useGetColorSettings();
  const { data: suspenses, isLoading, error } = useListSuspenses();

  const byDay = useMemo(() => {
    const map = new Map<string, typeof suspenses>();
    (suspenses ?? []).forEach((s) => {
      const key = s.dueDate.slice(0, 10);
      const arr = map.get(key) ?? [];
      arr.push(s);
      map.set(key, arr as typeof suspenses);
    });
    return map;
  }, [suspenses]);

  const days = useMemo(() => {
    const start = startOfWeek(startOfMonth(cursor));
    const end = endOfWeek(endOfMonth(cursor));
    const out: Date[] = [];
    let d = start;
    while (d <= end) {
      out.push(d);
      d = addDays(d, 1);
    }
    return out;
  }, [cursor]);

  return (
    <div className="flex-1 p-8 max-w-6xl mx-auto w-full flex flex-col h-full bg-muted/20">
      <div className="flex justify-between items-center mb-6 shrink-0 gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Suspense Calendar</h1>
          <p className="text-muted-foreground mt-2">
            Renewal action items plotted on their due dates.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" onClick={() => setCursor(addMonths(cursor, -1))}>
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <div className="w-40 text-center font-medium">
            {format(cursor, "MMMM yyyy")}
          </div>
          <Button variant="outline" size="icon" onClick={() => setCursor(addMonths(cursor, 1))}>
            <ChevronRight className="w-4 h-4" />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setCursor(new Date())}>
            Today
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center p-12">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      ) : error ? (
        <div className="text-destructive p-8">Failed to load calendar.</div>
      ) : (
        <div className="flex-1 overflow-auto bg-card rounded-md border shadow-sm">
          <div className="grid grid-cols-7 border-b sticky top-0 bg-card z-10">
            {WEEKDAYS.map((d) => (
              <div
                key={d}
                className="px-2 py-2 text-xs font-medium text-muted-foreground text-center"
              >
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((day) => {
              const key = format(day, "yyyy-MM-dd");
              const items = byDay.get(key) ?? [];
              const inMonth = isSameMonth(day, cursor);
              const isToday = isSameDay(day, new Date());
              return (
                <div
                  key={key}
                  className={`min-h-28 border-b border-r p-1.5 flex flex-col gap-1 ${
                    inMonth ? "bg-card" : "bg-muted/30"
                  }`}
                >
                  <div
                    className={`text-xs font-medium ${
                      isToday
                        ? "text-primary"
                        : inMonth
                          ? "text-foreground"
                          : "text-muted-foreground/50"
                    }`}
                  >
                    {isToday ? (
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        {format(day, "d")}
                      </span>
                    ) : (
                      format(day, "d")
                    )}
                  </div>
                  {items.map((s) => {
                    const tone = suspenseTone(s.dueDate, s.status, settings);
                    return (
                      <Link
                        key={s.id}
                        href={
                          s.leadId != null
                            ? `/leads/${s.leadId}`
                            : `/policies/${s.policyId}`
                        }
                        className={`text-[11px] leading-tight rounded px-1 py-0.5 truncate ${TONE_STYLES[tone].badge} ${
                          s.status === "complete" ? "line-through" : ""
                        }`}
                        title={`${s.milestone === "manual" ? s.title : SUSPENSE_MILESTONE_LABELS[s.milestone]} — ${s.clientName} (${s.agentName ?? "Unassigned"})`}
                      >
                        {s.clientName}
                      </Link>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
