begin;
create table public.protein_logs (
 user_id uuid primary key references auth.users(id) on delete cascade,
 revision integer not null check (revision > 0),
 payload jsonb not null check (jsonb_typeof(payload)='object')
);
alter table public.protein_logs enable row level security;
revoke all on public.protein_logs from public, anon, authenticated;
grant select, insert, update on public.protein_logs to authenticated;
create policy own_log on public.protein_logs for all to authenticated
 using ((select auth.uid()) = user_id)
 with check ((select auth.uid()) = user_id);
commit;
