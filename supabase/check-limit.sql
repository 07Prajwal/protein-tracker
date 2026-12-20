-- Optional Dashboard SQL Editor verification, after login-limit.sql.
-- Run the complete block before exposing the function. No Auth or tracker operations.
begin;
set local lock_timeout = '2s';
do $$
begin
  if has_table_privilege('anon','tracker_guard.budget','SELECT,INSERT,UPDATE,DELETE')
     or has_function_privilege('authenticated','public.tracker_login_slot()','EXECUTE')
     or not has_function_privilege('anon','public.tracker_login_slot()','EXECUTE') then
    raise exception 'Unexpected limiter grants';
  end if;
end;
$$;
update tracker_guard.budget set attempts = '{}';
set local role anon;
do $$
begin
  for i in 1..5 loop
    if public.tracker_login_slot() is not true then raise exception 'Early denial'; end if;
  end loop;
  if public.tracker_login_slot() is not false then raise exception 'Burst limit failed'; end if;
end;
$$;
reset role;
update tracker_guard.budget
  set attempts = array_fill(clock_timestamp() - interval '30 minutes', array[20]);
set local role anon;
do $$
begin
  if public.tracker_login_slot() is not false then raise exception 'Hourly limit failed'; end if;
end;
$$;
reset role;
update tracker_guard.budget
  set attempts = array_fill(clock_timestamp() - interval '61 minutes', array[20]);
set local role anon;
do $$
begin
  if public.tracker_login_slot() is not true then raise exception 'Expiry failed'; end if;
end;
$$;
rollback;
