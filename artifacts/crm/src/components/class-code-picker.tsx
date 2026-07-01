import { useState } from "react";
import { Check, ChevronsUpDown, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { CLASS_CODES, CLASS_CODE_MAP } from "@/lib/class-codes";

interface ClassCodePickerProps {
  value: string | null | undefined;
  onChange: (value: string | null) => void;
}

export function ClassCodePicker({ value, onChange }: ClassCodePickerProps) {
  const [open, setOpen] = useState(false);
  const selected = value ? CLASS_CODE_MAP[value] : undefined;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="flex items-center gap-2">
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="w-full justify-between font-normal"
          >
            <span className="truncate">
              {value
                ? selected
                  ? `${selected.code} - ${selected.title}`
                  : value
                : "Select class code..."}
            </span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        {value && (
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0 h-9 w-9 text-muted-foreground"
            title="Clear class code"
            onClick={() => onChange(null)}
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>
      <PopoverContent className="w-[360px] p-0" align="start">
        <Command
          filter={(itemValue, search) => {
            const c = CLASS_CODE_MAP[itemValue];
            if (!c) return 0;
            const haystack =
              `${c.code} ${c.title} ${c.description}`.toLowerCase();
            return haystack.includes(search.toLowerCase()) ? 1 : 0;
          }}
        >
          <CommandInput placeholder="Search code or description..." />
          <CommandList>
            <CommandEmpty>No class code found.</CommandEmpty>
            <CommandGroup>
              {CLASS_CODES.map((c) => (
                <CommandItem
                  key={c.code}
                  value={c.code}
                  onSelect={(current) => {
                    onChange(current === value ? null : current);
                    setOpen(false);
                  }}
                  className="items-start"
                >
                  <Check
                    className={cn(
                      "mr-2 h-4 w-4 shrink-0 mt-0.5",
                      value === c.code ? "opacity-100" : "opacity-0",
                    )}
                  />
                  <div className="min-w-0">
                    <div className="font-medium">
                      {c.code} - {c.title}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {c.description}
                    </div>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
