-- External references on tasks no longer have to be unique within a project (FR-ITEM-01): several
-- tasks may point at the same ticket or page. A plain index keeps lookups by reference fast.

drop index if exists public.work_items_project_external_ref_key;

create index if not exists work_items_project_external_ref_idx
  on public.work_items (project_id, external_ref) where external_ref is not null;
