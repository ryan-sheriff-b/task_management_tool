"use client";

import type { ComponentProps } from "react";
import { NativeSelect } from "@/components/native-select";

/**
 * A select inside a plain GET form that submits the form as soon as the value changes
 * (filters such as Lead, Week, Project). Put a <noscript> submit button next to it so the
 * form still works without JavaScript.
 */
export function AutoSubmitSelect(props: ComponentProps<typeof NativeSelect>) {
  return (
    <NativeSelect
      {...props}
      onChange={(event) => {
        props.onChange?.(event);
        event.currentTarget.form?.requestSubmit();
      }}
    />
  );
}
