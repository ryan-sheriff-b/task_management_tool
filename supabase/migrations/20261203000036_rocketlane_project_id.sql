-- Optional Rocketlane project ID on projects (FR-PROJ-01), set when a project is created or in its
-- settings (the project's Lead or a system admin, as for other settings; frozen while archived).
-- Letters, digits, "-" or "_", up to 50 characters; no two projects may share one.

update public.projects set rocketlane_project_id = nullif(btrim(rocketlane_project_id), '')
 where rocketlane_project_id is not null;

alter table public.projects
  add constraint projects_rocketlane_project_id_format
  check (rocketlane_project_id is null or rocketlane_project_id ~ '^[A-Za-z0-9_-]{1,50}$');

create unique index if not exists projects_rocketlane_project_id_key
  on public.projects (rocketlane_project_id) where rocketlane_project_id is not null;
