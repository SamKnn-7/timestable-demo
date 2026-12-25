-- Accounts: one saved plan per student, and one optional Loop calendar link.
-- Rules: a student reaches only their own rows, a signed-out visitor reaches nothing,
-- and no student, not even the owner, can read a saved link back.

-- ---------- Plans ----------
-- `data` is the same object the app keeps in the browser (js/state.js).
create table public.plans (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 2000000),
  revision integer not null default 1,
  updated_at timestamptz not null default now()
);

-- The revision goes up by one on every save. A device saves with "where revision = <the one I last saw>",
-- so a stale device changes no rows and has to ask the student, instead of overwriting newer work.
create function public.plans_stamp() returns trigger language plpgsql set search_path = '' as $$
begin
  new.revision := case when tg_op = 'INSERT' then 1 else old.revision + 1 end;
  new.updated_at := now();
  return new;
end $$;
create trigger plans_stamp before insert or update on public.plans for each row execute function public.plans_stamp();

-- ---------- Loop calendar links ----------
-- What the student may see: when it was last read, what went wrong, and the last good copy.
create table public.calendar_links (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now(),
  checked_at timestamptz not null default now(),
  fetched_at timestamptz not null default now(),
  problem text check (length(problem) <= 40),
  calendar text not null check (octet_length(calendar) <= 2000000)
);
-- The link itself, encrypted by the server before it gets here. Removed with its row above.
create table public.calendar_link_secrets (
  user_id uuid primary key references public.calendar_links (user_id) on delete cascade,
  sealed text not null check (sealed like 'v1.%' and length(sealed) <= 2000)
);

-- ---------- Who can do what ----------
alter table public.plans enable row level security;
alter table public.calendar_links enable row level security;
alter table public.calendar_link_secrets enable row level security; -- no policy, so no student gets in

-- Start from nothing, because some projects hand out access to every new table.
revoke all on public.plans, public.calendar_links, public.calendar_link_secrets from public, anon, authenticated, service_role;
grant select, delete, insert (user_id, data), update (data) on public.plans to authenticated;
grant select, delete on public.calendar_links to authenticated;
grant select, insert, update, delete on public.calendar_links, public.calendar_link_secrets to service_role;

create policy "Read own plan" on public.plans for select to authenticated using ((select auth.uid()) = user_id);
create policy "Create own plan" on public.plans for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Change own plan" on public.plans for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Delete own plan" on public.plans for delete to authenticated using ((select auth.uid()) = user_id);
create policy "Read own link status" on public.calendar_links for select to authenticated using ((select auth.uid()) = user_id);
create policy "Remove own link" on public.calendar_links for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------- Deleting an account ----------
-- Removes the sign-in, and everything above goes with it.
create function public.delete_my_account() returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  delete from auth.users where id = auth.uid();
end $$;

-- ---------- Used only by the server ----------
create function public.save_calendar_link(p_user uuid, p_sealed text, p_calendar text) returns void language sql set search_path = '' as $$
  insert into public.calendar_links (user_id, calendar) values (p_user, p_calendar)
    on conflict (user_id) do update set added_at = now(), checked_at = now(), fetched_at = now(), problem = null, calendar = excluded.calendar;
  insert into public.calendar_link_secrets (user_id, sealed) values (p_user, p_sealed)
    on conflict (user_id) do update set sealed = excluded.sealed;
$$;

-- Hands out links not tried for 8 hours, so at most three times a day each. They are marked as tried
-- before the server reads them, so a crash can't cause a rush of repeats. After 14 days without
-- success a link is left alone until the student adds it again.
create function public.claim_calendar_links(p_max integer) returns table (user_id uuid, sealed text) language sql set search_path = '' as $$
  with due as (
    select l.user_id from public.calendar_links l
    where l.checked_at < now() - interval '8 hours' and l.fetched_at > now() - interval '14 days'
    order by l.checked_at limit p_max for update skip locked
  ), marked as (
    update public.calendar_links l set checked_at = now() from due where l.user_id = due.user_id returning l.user_id
  )
  select s.user_id, s.sealed from public.calendar_link_secrets s join marked on marked.user_id = s.user_id;
$$;

-- Saves a new copy, or notes the problem and keeps the last good one. Does nothing if the student
-- removed or replaced the link while it was being read.
create function public.record_calendar_check(p_user uuid, p_sealed text, p_calendar text, p_problem text) returns void language sql set search_path = '' as $$
  update public.calendar_links l set
    problem = p_problem,
    calendar = case when p_problem is null then p_calendar else l.calendar end,
    fetched_at = case when p_problem is null then now() else l.fetched_at end
  where l.user_id = p_user and exists (select 1 from public.calendar_link_secrets s where s.user_id = p_user and s.sealed = p_sealed);
$$;

revoke all on function public.plans_stamp(), public.delete_my_account(), public.save_calendar_link(uuid, text, text),
  public.claim_calendar_links(integer), public.record_calendar_check(uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.delete_my_account() to authenticated;
grant execute on function public.save_calendar_link(uuid, text, text), public.claim_calendar_links(integer),
  public.record_calendar_check(uuid, text, text, text) to service_role;
