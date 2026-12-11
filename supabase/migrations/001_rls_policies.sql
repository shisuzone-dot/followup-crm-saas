-- Returns every business the signed-in user belongs to (as owner or team member).
create or replace function public.current_business_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.businesses where owner_id = auth.uid()
  union
  select business_id from public.team_members
  where user_id = auth.uid() and business_id is not null
$$;

revoke all on function public.current_business_ids() from public;
grant execute on function public.current_business_ids() to authenticated;

-- businesses
drop policy if exists "businesses select" on public.businesses;
drop policy if exists "businesses insert" on public.businesses;
drop policy if exists "businesses update" on public.businesses;

create policy "businesses select" on public.businesses for select to authenticated
  using (owner_id = auth.uid() or id in (select public.current_business_ids()));
create policy "businesses insert" on public.businesses for insert to authenticated
  with check (owner_id = auth.uid());
create policy "businesses update" on public.businesses for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- team_members (members can read their team; only the business owner manages it)
drop policy if exists "team select" on public.team_members;
drop policy if exists "team insert" on public.team_members;
drop policy if exists "team update" on public.team_members;
drop policy if exists "team delete" on public.team_members;

create policy "team select" on public.team_members for select to authenticated
  using (user_id = auth.uid() or business_id in (select public.current_business_ids()));
create policy "team insert" on public.team_members for insert to authenticated
  with check (business_id in (select id from public.businesses where owner_id = auth.uid()));
create policy "team update" on public.team_members for update to authenticated
  using (business_id in (select id from public.businesses where owner_id = auth.uid()))
  with check (business_id in (select id from public.businesses where owner_id = auth.uid()));
create policy "team delete" on public.team_members for delete to authenticated
  using (business_id in (select id from public.businesses where owner_id = auth.uid()));

-- All other tenant tables: full access inside your own business only
do $$
declare t text;
begin
  foreach t in array array['leads','follow_ups','activity_logs','bookings','ai_knowledge','messages']
  loop
    execute format('drop policy if exists "tenant select" on public.%I', t);
    execute format('drop policy if exists "tenant insert" on public.%I', t);
    execute format('drop policy if exists "tenant update" on public.%I', t);
    execute format('drop policy if exists "tenant delete" on public.%I', t);

    execute format('create policy "tenant select" on public.%I for select to authenticated
      using (business_id in (select public.current_business_ids()))', t);
    execute format('create policy "tenant insert" on public.%I for insert to authenticated
      with check (business_id in (select public.current_business_ids()))', t);
    execute format('create policy "tenant update" on public.%I for update to authenticated
      using (business_id in (select public.current_business_ids()))
      with check (business_id in (select public.current_business_ids()))', t);
    execute format('create policy "tenant delete" on public.%I for delete to authenticated
      using (business_id in (select public.current_business_ids()))', t);
  end loop;
end $$;
