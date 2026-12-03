"use client";

import {
  Children,
  Fragment,
  isValidElement,
  useRef,
  useState,
  type ChangeEvent,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from "react";
import { Select } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

type Option = { value: string; label: string; disabled: boolean };

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children);
  return "";
}

/** The <option> elements among the children (arrays and fragments are flattened). */
function optionsOf(children: ReactNode): Option[] {
  const out: Option[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment) {
      out.push(...optionsOf((child.props as { children?: ReactNode }).children));
      return;
    }
    if (child.type === "option") {
      const props = (child as ReactElement<ComponentProps<"option">>).props;
      const label = textOf(props.children);
      out.push({ value: String(props.value ?? label), label, disabled: Boolean(props.disabled) });
    }
  });
  return out;
}

/**
 * The app's dropdown. Same API as a native <select> (name, value / defaultValue, onChange,
 * required, disabled, form, <option> children), so plain forms, Server Actions and auto-submit
 * filters keep working: a hidden native select carries the value and fires the real `change`
 * event. What people see is a styled trigger and list (design-system colours, check mark on the
 * chosen item, keyboard and type-ahead from Base UI) instead of the operating system's menu.
 */
export function NativeSelect({
  className,
  children,
  value: controlled,
  defaultValue,
  onChange,
  disabled,
  "aria-label": ariaLabel,
  ...rest
}: ComponentProps<"select">) {
  const options = optionsOf(children);
  const first = options.find((o) => !o.disabled)?.value ?? options[0]?.value ?? "";
  const [internal, setInternal] = useState<string>(
    defaultValue !== undefined && defaultValue !== null ? String(defaultValue) : first,
  );
  const current = controlled !== undefined && controlled !== null ? String(controlled) : internal;
  const selected = options.find((o) => o.value === current);
  const nativeRef = useRef<HTMLSelectElement>(null);

  // A choice in the styled list is applied to the hidden native select and announced with a real
  // change event, so React onChange handlers and form.requestSubmit() see the usual event.
  function choose(next: string) {
    const el = nativeRef.current;
    if (!el || next === current) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
    setter?.call(el, next);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function onNativeChange(event: ChangeEvent<HTMLSelectElement>) {
    if (controlled === undefined) setInternal(event.target.value);
    onChange?.(event);
  }

  return (
    <>
      <Select.Root
        value={current}
        onValueChange={(next) => choose(String(next ?? ""))}
        disabled={disabled}
      >
        <Select.Trigger
          aria-label={ariaLabel}
          className={cn(
            "group/sel flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-[10px] border border-border bg-control px-3 text-left text-sm text-ink transition-colors outline-none select-none",
            "hover:border-border-hover focus-visible:border-focus focus-visible:ring-3 focus-visible:ring-focus/40",
            "disabled:cursor-not-allowed disabled:opacity-50 data-[popup-open]:border-focus",
            className,
          )}
        >
          <span className={cn("min-w-0 truncate", !selected || selected.value === "" ? "text-ink-2" : "text-ink")}>
            {selected?.label ?? "Select…"}
          </span>
          <ChevronDown
            aria-hidden="true"
            className="size-4 shrink-0 text-ink-3 transition-transform duration-150 group-data-[popup-open]/sel:rotate-180"
          />
        </Select.Trigger>
        <Select.Portal>
          <Select.Positioner side="bottom" align="start" sideOffset={6} alignItemWithTrigger={false} className="z-[60] outline-none">
            <Select.Popup
              className={cn(
                "max-h-[min(var(--available-height),320px)] min-w-[var(--anchor-width)] origin-[var(--transform-origin)] overflow-y-auto rounded-[12px] border border-border bg-popover p-1 text-ink shadow-[0_18px_48px_-16px_rgba(11,11,11,0.35)] outline-none",
                "transition-[opacity,transform] duration-150 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0",
                "[scrollbar-width:thin]",
              )}
            >
              <Select.List className="outline-none">
                {options.map((o) => (
                  <Select.Item
                    key={o.value}
                    value={o.value}
                    disabled={o.disabled}
                    className={cn(
                      "relative flex min-h-8 cursor-default items-center gap-2 rounded-[8px] py-1.5 pr-8 pl-2.5 text-[13px] outline-none select-none",
                      "data-[highlighted]:bg-control-hover data-[selected]:font-medium",
                      "data-[disabled]:pointer-events-none data-[disabled]:opacity-40",
                    )}
                  >
                    <Select.ItemText className="min-w-0 truncate">{o.label}</Select.ItemText>
                    <Select.ItemIndicator className="absolute right-2.5 inline-flex text-focus">
                      <Check aria-hidden="true" className="size-4" />
                    </Select.ItemIndicator>
                  </Select.Item>
                ))}
              </Select.List>
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
      {/* Carries the value for forms and fires the real change event (see choose). */}
      <select
        {...rest}
        ref={nativeRef}
        value={current}
        onChange={onNativeChange}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
      >
        {children}
      </select>
    </>
  );
}
