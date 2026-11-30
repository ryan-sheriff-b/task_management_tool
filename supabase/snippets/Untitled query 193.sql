-- PM (Project Admin) of PAY and RTL
insert into public.project_members (project_id, user_id, project_role)
select p.id, u.id, 'admin' from public.projects p, public.profiles u
where p.key in ('PAY','RTL') and u.email = 'rahman.b@makoitlab.com'
on conflict (project_id, user_id) do update set project_role = 'admin';

-- Employee (developer) on PAY and RTL
insert into public.project_members (project_id, user_id, project_role)
select p.id, u.id, 'member' from public.projects p, public.profiles u
where p.key in ('PAY','RTL') and u.email = 'rahman.b@makoitlab.com'
on conflict (project_id, user_id) do update set project_role = 'member';

-- System Admin (sees the Admin menu)
update public.profiles set global_role = 'system_admin'
where email = 'rahman.b@makoitlab.com';
