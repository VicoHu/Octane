-- 仅适用于 P0 合成数据。
create schema octane_p0_trial;
revoke all on schema octane_p0_trial from public, anon, authenticated;
grant usage on schema octane_p0_trial to authenticated;

-- 仅由离线控制器预置设备，不能用普通 JWT 自行登记。
create table octane_p0_trial.devices (
  device text primary key,
  owner_id text not null check (owner_id ~ '[^[:space:]]'),
  proof_hash text not null check (proof_hash ~ '^[0-9a-f]{64}$')
);
revoke all on octane_p0_trial.devices from public, anon, authenticated;
grant select (device) on octane_p0_trial.devices to authenticated;
grant delete on octane_p0_trial.devices to authenticated;
alter table octane_p0_trial.devices enable row level security;
create policy bound_device on octane_p0_trial.devices to authenticated using (
  auth.role() = 'authenticated' and owner_id = auth.uid()::text
  and device = (nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-octane-device')
  and proof_hash = encode(sha256(convert_to(
    nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-octane-proof', 'UTF8'
  )), 'hex')
);

create table octane_p0_trial.bookmarks (
  owner_id text primary key,
  value text not null
);
revoke all on octane_p0_trial.bookmarks from public, anon, authenticated;
grant select, insert on octane_p0_trial.bookmarks to authenticated;
alter table octane_p0_trial.bookmarks enable row level security;
create policy own_bookmark on octane_p0_trial.bookmarks to authenticated
  using (owner_id = auth.uid()::text and exists (select from octane_p0_trial.devices));

create function public.octane_p0_trial_v1(p_device text, p_action text, p_value text)
returns jsonb language plpgsql security invoker set search_path = pg_catalog
as $$
declare
  headers jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
begin
  if nullif(headers ->> 'x-octane-device', '') is null or nullif(headers ->> 'x-octane-proof', '') is null then
    raise invalid_parameter_value;
  end if;
  if current_setting('transaction_isolation') <> 'read committed' then
    raise insufficient_privilege;
  end if;
  -- 逐设备串行，等待撤销提交后用新快照核验凭据。
  perform pg_advisory_xact_lock(hashtextextended(p_device, 0));
  if not exists (select from octane_p0_trial.devices where device = p_device) then
    raise insufficient_privilege;
  end if;
  if p_action = 'write' then
    if p_value is distinct from 'https://example.invalid/octane-p0' then
      raise insufficient_privilege;
    end if;
    insert into octane_p0_trial.bookmarks values (auth.uid()::text, p_value)
      on conflict (owner_id) do nothing;
    return '{"ok":true}'::jsonb;
  end if;
  if p_action = 'revoke' and p_value is null then
    delete from octane_p0_trial.devices where device = p_device;
    if not found then
      raise insufficient_privilege;
    end if;
    return '{"ok":true}'::jsonb;
  end if;
  if p_action is distinct from 'read' or p_value is not null then
    raise insufficient_privilege;
  end if;
  return jsonb_build_object('value', (select value from octane_p0_trial.bookmarks));
end $$;
revoke all on function public.octane_p0_trial_v1(text, text, text) from public, anon;
grant execute on function public.octane_p0_trial_v1(text, text, text) to authenticated;
