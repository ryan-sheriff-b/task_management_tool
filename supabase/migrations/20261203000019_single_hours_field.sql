-- One hours field (FR-ITEM-02, FR-AVL-01). The app shows only "Estimate (h)"; planned load keeps
-- reading remaining_h, which the database now keeps equal to the estimate for open tasks:
--   * inserting or changing estimate_h on an open task sets remaining_h to the same value;
--   * completing a task still sets remaining_h to 0 (work_items_status_sync);
--   * reopening a task restores remaining_h from estimate_h (null when there is no estimate,
--     so the project's default estimate applies and the task is flagged "No estimate").
-- Runs before work_items_status_sync (triggers fire in name order: hours_sync < status_sync).

-- Align open tasks without firing per-row triggers (no history rows for this one-off fix).
-- The value that drives load today (remaining, else estimate) becomes the single value.
alter table public.work_items disable trigger work_items_before_update;
alter table public.work_items disable trigger work_items_history;

update public.work_items
   set estimate_h = coalesce(remaining_h, estimate_h),
       remaining_h = coalesce(remaining_h, estimate_h)
 where status <> 'done'
   and remaining_h is distinct from estimate_h;

-- An estimate is empty or 0.25–999 h (the app also asks for quarter hours). A 0 estimate on an
-- open task meant "nothing planned"; it becomes empty so the project default applies.
update public.work_items set estimate_h = null, remaining_h = null where status <> 'done' and estimate_h = 0;
update public.work_items set estimate_h = 999 where estimate_h > 999;

alter table public.work_items enable trigger work_items_before_update;
alter table public.work_items enable trigger work_items_history;

alter table public.work_items
  add constraint work_items_estimate_range check (estimate_h is null or (estimate_h >= 0.25 and estimate_h <= 999));

create or replace function private.work_items_hours_sync()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if new.status = 'done' then
    return new;  -- work_items_status_sync clears remaining_h when a task is completed
  end if;

  if tg_op = 'INSERT' then
    if new.estimate_h is not null then
      new.remaining_h := new.estimate_h;
    end if;
    return new;
  end if;

  if new.estimate_h is distinct from old.estimate_h then
    new.remaining_h := new.estimate_h;
  elsif old.status = 'done' then
    -- Reopened: the work is open again, so its estimate counts again.
    new.remaining_h := new.estimate_h;
  end if;
  return new;
end;
$$;

revoke execute on function private.work_items_hours_sync() from public, anon;
grant execute on function private.work_items_hours_sync() to authenticated, service_role;

create trigger work_items_hours_sync
  before insert or update on public.work_items
  for each row execute function private.work_items_hours_sync();
