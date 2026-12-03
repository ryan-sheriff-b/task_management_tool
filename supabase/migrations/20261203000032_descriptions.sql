-- Descriptions for tasks and projects (FR-ITEM-01, FR-PROJ-01).
--   * work_items.description: optional, up to 5000 characters. Who may change it follows the task
--     rules already in place (assignee, the project's Lead or a system admin; RLS + 0005 trigger),
--     and every change is recorded in the task history as description_changed.
--   * projects.description: optional, up to 2000 characters; changed like the other project
--     settings (the project's Lead or a system admin; frozen while archived, migration 0023).
-- Empty text is stored as null.

alter type public.item_event_type add value if not exists 'description_changed';

alter table public.work_items
  add column description text
  check (description is null or (char_length(description) between 1 and 5000));

alter table public.projects
  add column description text
  check (description is null or (char_length(description) between 1 and 2000));

-- As migration 0025, plus the description on "created" and a description_changed event.
create or replace function private.work_items_history()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_id uuid := new.id;
begin
  if tg_op = 'INSERT' then
    insert into public.item_events (work_item_id, event_type, actor_id, after)
    values (v_id, 'created', v_actor, jsonb_build_object(
      'key', new.key, 'title', new.title, 'type', new.type, 'stage', new.stage,
      'assignee_id', new.assignee_id, 'estimate_h', new.estimate_h, 'due_date', new.due_date,
      'external_ref', new.external_ref, 'description', new.description
    ));
    return null;
  end if;

  if new.stage is distinct from old.stage then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (v_id, 'stage_changed', v_actor,
      jsonb_build_object('stage', old.stage),
      jsonb_build_object('stage', new.stage));
  end if;

  if new.assignee_id is distinct from old.assignee_id then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (v_id, 'assignee_changed', v_actor,
      jsonb_build_object('assignee_id', old.assignee_id),
      jsonb_build_object('assignee_id', new.assignee_id));
  end if;

  if new.estimate_h is distinct from old.estimate_h then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (v_id, 'estimate_changed', v_actor,
      jsonb_build_object('estimate_h', old.estimate_h),
      jsonb_build_object('estimate_h', new.estimate_h));
  end if;

  if new.due_date is distinct from old.due_date then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (v_id, 'due_changed', v_actor,
      jsonb_build_object('due_date', old.due_date),
      jsonb_build_object('due_date', new.due_date));
  end if;

  if new.title is distinct from old.title then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (v_id, 'title_changed', v_actor,
      jsonb_build_object('title', old.title),
      jsonb_build_object('title', new.title));
  end if;

  if new.type is distinct from old.type then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (v_id, 'type_changed', v_actor,
      jsonb_build_object('type', old.type),
      jsonb_build_object('type', new.type));
  end if;

  if new.external_ref is distinct from old.external_ref then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (v_id, 'external_ref_changed', v_actor,
      jsonb_build_object('external_ref', old.external_ref),
      jsonb_build_object('external_ref', new.external_ref));
  end if;

  if new.description is distinct from old.description then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (v_id, 'description_changed', v_actor,
      jsonb_build_object('description', old.description),
      jsonb_build_object('description', new.description));
  end if;

  return null;
end;
$$;
