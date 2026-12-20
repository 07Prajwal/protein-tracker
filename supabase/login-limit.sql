-- Run once in the tracker project as the SQL Editor owner.
-- One shared rolling budget across all function instances. No PII or request bodies.
begin;
create schema tracker_guard;
revoke all on schema tracker_guard from public, anon, authenticated;
create table tracker_guard.budget (
  singleton boolean primary key check (singleton),
  attempts timestamptz[] not null default '{}'
);
alter table tracker_guard.budget enable row level security;
revoke all on tracker_guard.budget from public, anon, authenticated;
insert into tracker_guard.budget(singleton) values (true);

-- The only exposed operation consumes a slot. No parameters, resets or tracker access.
create function public.tracker_login_slot() returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  history timestamptz[];
  stamp timestamptz;
  recent integer;
begin
  select attempts into strict history from tracker_guard.budget
    where singleton for update;
  stamp := clock_timestamp();
  select coalesce(array_agg(t),'{}'::timestamptz[]),
         count(*) filter (where t > stamp - interval '10 minutes')
    into history, recent
    from unnest(history) as slots(t) where t > stamp - interval '1 hour';
  if recent >= 5 or cardinality(history) >= 20 then
    return false;
  end if;
  update tracker_guard.budget set attempts = array_append(history,stamp) where singleton;
  if not found then raise exception 'budget unavailable'; end if;
  return true;
end;
$$;
revoke all on function public.tracker_login_slot() from public, anon, authenticated;
grant execute on function public.tracker_login_slot() to anon;
commit;
