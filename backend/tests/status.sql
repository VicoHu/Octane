-- D03 本地候选，仅在专用空库内预演。
create schema octane_sync;
create table octane_sync.accounts (
  owner text primary key,
  generation text not null,
  head bigint not null,
  floor bigint not null,
  unique (owner, generation)
);
create table octane_sync.bindings (
  owner text not null,
  generation text not null,
  id text not null,
  scope_version bigint not null,
  active boolean not null default false,
  primary key (owner, generation, id),
  foreign key (owner, generation) references octane_sync.accounts (owner, generation)
);
revoke all on schema octane_sync from public, anon, authenticated;
revoke all on octane_sync.accounts, octane_sync.bindings from public, anon, authenticated;
grant usage on schema octane_sync to authenticated;
grant select on octane_sync.accounts, octane_sync.bindings to authenticated;
alter table octane_sync.accounts enable row level security;
alter table octane_sync.bindings enable row level security;
create policy account_read on octane_sync.accounts for select to authenticated
  using (p0_trust.email_allowed() is true and owner = auth.uid());
create policy binding_read on octane_sync.bindings for select to authenticated
  using (active and p0_trust.email_allowed() is true and owner = auth.uid());

create function public.sync_status_v1(
  "protocolVersion" integer, "bindingId" text, generation text, "scopeVersion" text
) returns jsonb
language sql stable security invoker set search_path = pg_catalog
begin atomic
  select jsonb_build_object('generation', a.generation, 'head', a.head::text, 'floor', a.floor::text)
  from octane_sync.accounts a
  join octane_sync.bindings b using (owner, generation)
  where p0_trust.email_allowed() is true and a.owner = auth.uid() and $1 = 1 and b.id = $2
    and b.active and a.generation = $3 and b.scope_version::text = $4;
end;
revoke all on function public.sync_status_v1(integer, text, text, text) from public, anon;
grant execute on function public.sync_status_v1(integer, text, text, text) to authenticated;
