-- Apply once to a dedicated Supabase project before enabling accountService.
create table public.hc_profiles (
  owner uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null check (revision > 0),
  payload jsonb not null check (jsonb_typeof(payload)='object' and octet_length(payload::text)<=1000000)
);
alter table public.hc_profiles enable row level security;
revoke all on public.hc_profiles from public, anon, authenticated;
grant select,insert,update (revision,payload) on public.hc_profiles to authenticated;
create policy own_hc_profile on public.hc_profiles for all to authenticated
  using ((select auth.uid())=owner) with check ((select auth.uid())=owner);
