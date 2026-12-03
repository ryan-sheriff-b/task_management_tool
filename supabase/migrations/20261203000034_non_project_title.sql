-- Non-project time gets a title (required) and an optional description (FR-AVL-01), e.g.
-- "Client X pre-sales demo" with notes. Existing rows take their category name as the title.
-- Who may write rows is unchanged (the person themselves or a system admin, migration 0004).

alter table public.non_project_time
  add column title text,
  add column description text;

update public.non_project_time
   set title = case category
     when 'training' then 'Training'
     when 'pre_sales' then 'Pre-sales'
     when 'internal_meeting' then 'Internal meeting'
     when 'interview' then 'Interview'
     else 'Other'
   end
 where title is null;

alter table public.non_project_time
  alter column title set not null,
  add constraint non_project_time_title_length check (char_length(btrim(title)) between 1 and 120),
  add constraint non_project_time_description_length
    check (description is null or char_length(description) between 1 and 1000);
