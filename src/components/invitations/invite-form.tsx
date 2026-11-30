"use client";

import { useActionState, useEffect, useRef } from "react";
import { createInvitation, type InviteActionResult } from "@/app/(app)/admin/invitations-actions";
import { InviteResultCard } from "@/components/invitations/invite-result-card";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Input } from "@/components/ui/input";
import { Dot } from "@/components/dash/pill";
import { SubmitButton } from "@/components/submit-button";

type InviteFormProps =
  | {
      variant: "admin";
      inviterName: string;
      timeZone: string;
      projects: { id: string; key: string; name: string }[];
      teamOptions: { value: string; label: string }[];
    }
  | {
      variant: "project";
      inviterName: string;
      timeZone: string;
      projectId: string;
    };

const PROJECT_ROLE_OPTIONS = (
  <>
    <option value="member">Member</option>
    <option value="admin">PM (admin)</option>
  </>
);

/**
 * Invite by email. The admin variant picks any number of projects (each with a role) and an
 * optional team and lead. The project variant invites to one project only, with the role set there.
 */
export function InviteForm(props: InviteFormProps) {
  const [state, formAction, pending] = useActionState<InviteActionResult, FormData>(createInvitation, null);
  const formRef = useRef<HTMLFormElement>(null);

  // Clear the inputs once an invitation is saved, so the same address is not sent twice by accident.
  useEffect(() => {
    if (state?.ok) formRef.current?.reset();
  }, [state]);

  return (
    <div className="flex flex-col gap-4">
      <form ref={formRef} action={formAction} aria-label="Invite by email" className="flex flex-col gap-4">
        <fieldset disabled={pending} className="contents">
          {props.variant === "project" ? (
            <>
              <input type="hidden" name="projectId" value={props.projectId} />
              <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,9rem)_auto]">
                <Field label="Email" className="col-span-2 sm:col-span-1">
                  <Input name="email" type="email" required autoComplete="off" />
                </Field>
                <Field label="Name (optional)">
                  <Input name="name" maxLength={120} autoComplete="off" />
                </Field>
                <Field label="Role in this project">
                  <NativeSelect name={`projectRole-${props.projectId}`} defaultValue="member">
                    {PROJECT_ROLE_OPTIONS}
                  </NativeSelect>
                </Field>
                <SubmitButton className="w-full sm:w-auto">
                  Send invitation
                </SubmitButton>
              </div>
            </>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,11rem)]">
                <Field label="Email">
                  <Input name="email" type="email" required autoComplete="off" />
                </Field>
                <Field label="Name (optional)">
                  <Input name="name" maxLength={120} autoComplete="off" />
                </Field>
                <Field label="Global role">
                  <NativeSelect name="globalRole" defaultValue="user">
                    <option value="user">User</option>
                    <option value="system_admin">System admin</option>
                  </NativeSelect>
                </Field>
              </div>

              <fieldset className="flex flex-col gap-2.5">
                <legend className="label-caps mb-1.5">Projects</legend>
                {props.projects.length === 0 ? (
                  <p className="text-xs text-ink-3">There are no projects yet. Create one first.</p>
                ) : null}
                {props.projects.map((project) => (
                  <div key={project.id} className="flex flex-wrap items-center gap-3">
                    <label className="flex min-w-0 flex-1 items-center gap-2.5 text-sm text-ink">
                      <input
                        type="checkbox"
                        name="projectId"
                        value={project.id}
                        className="size-4 shrink-0 accent-(--primary)"
                      />
                      <span className="font-mono text-xs text-ink-3">{project.key}</span>
                      <span className="truncate">{project.name}</span>
                    </label>
                    <NativeSelect
                      name={`projectRole-${project.id}`}
                      defaultValue="member"
                      aria-label={`Role in ${project.name}`}
                      className="w-36"
                    >
                      {PROJECT_ROLE_OPTIONS}
                    </NativeSelect>
                  </div>
                ))}
              </fieldset>

              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                <Field label="Team and lead (optional)">
                  <NativeSelect name="teamLead" defaultValue="">
                    <option value="">No team</option>
                    {props.teamOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <SubmitButton className="w-full sm:w-auto">
                  {pending ? "Sending…" : "Send invitation"}
                </SubmitButton>
              </div>
            </>
          )}
        </fieldset>
      </form>

      {state && !state.ok ? (
        <p role="alert" className="flex items-center gap-2 text-xs text-ink-2">
          <Dot tone="critical" />
          <span>{state.error}</span>
        </p>
      ) : null}

      {state?.ok ? (
        <InviteResultCard invite={state.invite} inviterName={props.inviterName} timeZone={props.timeZone} />
      ) : null}
    </div>
  );
}
