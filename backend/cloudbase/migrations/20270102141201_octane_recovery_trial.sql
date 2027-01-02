-- 仅用于可回滚的 P0 合成试验。
create schema octane_p0_trial;
revoke all on schema octane_p0_trial from public, anon, authenticated;
grant usage on schema octane_p0_trial to authenticated;

-- 控制器预置当前实验的设备与合成主体。普通用户只能在登记证明匹配时看到设备号及期限。
create table octane_p0_trial.devices (
  device text primary key check (device ~ '[^[:space:]]'),
  owner_id text not null check (owner_id ~ '[^[:space:]]'),
  enroll_hash text not null check (enroll_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null default clock_timestamp() + interval '2 hours'
);
revoke all on octane_p0_trial.devices from public, anon, authenticated;
grant select (device, expires_at) on octane_p0_trial.devices to authenticated;
alter table octane_p0_trial.devices enable row level security;
create policy can_enroll on octane_p0_trial.devices for select to authenticated using (
  auth.role() = 'authenticated' and owner_id = auth.uid()::text and expires_at > clock_timestamp()
  and device = (nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-octane-device')
  and enroll_hash = encode(sha256(convert_to(
    nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-octane-enroll', 'UTF8'
  )), 'hex')
);

create table octane_p0_trial.bindings (
  device text primary key references octane_p0_trial.devices,
  owner_id text not null default auth.uid()::text,
  proof_hash text not null check (proof_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null
);
revoke all on octane_p0_trial.bindings from public, anon, authenticated;
grant insert (device, proof_hash, expires_at) on octane_p0_trial.bindings to authenticated;
alter table octane_p0_trial.bindings enable row level security;
create policy enroll_binding on octane_p0_trial.bindings for insert to authenticated with check (
  owner_id = auth.uid()::text and expires_at <= clock_timestamp() + interval '30 minutes'
  and exists (select from octane_p0_trial.devices d
              where d.device = bindings.device and d.expires_at >= bindings.expires_at)
);

grant select (device) on octane_p0_trial.bindings to authenticated;
grant delete on octane_p0_trial.bindings to authenticated;
-- 受信任的登记请求能取代旧绑定，但不能用登记权限读写书签。
create policy current_binding on octane_p0_trial.bindings to authenticated using (
  auth.role() = 'authenticated' and owner_id = auth.uid()::text
  and device = (nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-octane-device')
  and (exists (select from octane_p0_trial.devices where device = bindings.device)
    or (expires_at > clock_timestamp()
      and proof_hash = encode(sha256(convert_to(
        nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-octane-proof', 'UTF8'
      )), 'hex')))
) with check (false);

create table octane_p0_trial.bookmarks (
  owner_id text primary key default auth.uid()::text,
  value text not null check (value = 'https://example.invalid/octane-p0')
);
revoke all on octane_p0_trial.bookmarks from public, anon, authenticated;
grant select (value) on octane_p0_trial.bookmarks to authenticated;
grant insert (value) on octane_p0_trial.bookmarks to authenticated;
alter table octane_p0_trial.bookmarks enable row level security;
create policy own_bookmark on octane_p0_trial.bookmarks to authenticated using (
  owner_id = auth.uid()::text
  and not (nullif(current_setting('request.headers', true), '')::jsonb ? 'x-octane-enroll')
  and exists (select from octane_p0_trial.bindings)
);

create function public.octane_p0_trial_v2(p_device text, p_action text, p_value text)
returns jsonb language plpgsql security invoker set search_path = pg_catalog
as $$
declare
  headers jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
  proof text := nullif(headers ->> 'x-octane-proof', '');
begin
  if p_device is null or (headers ->> 'x-octane-device') is distinct from p_device or proof is null then
    raise invalid_parameter_value;
  end if;
  if proof !~ '^[A-Za-z0-9_-]{43}$' or proof = (headers ->> 'x-octane-enroll') then
    raise insufficient_privilege;
  end if;
  if current_setting('transaction_isolation') <> 'read committed' then
    raise insufficient_privilege;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_device, 0));
  if p_action = 'activate' and p_value is null then
    if coalesce(headers ->> 'x-octane-enroll', '') !~ '^[A-Za-z0-9_-]{43}$' then
      raise insufficient_privilege;
    end if;
    delete from octane_p0_trial.bindings where device = p_device;
    insert into octane_p0_trial.bindings (device, proof_hash, expires_at)
      select device, encode(sha256(convert_to(proof, 'UTF8')), 'hex'),
             least(expires_at, clock_timestamp() + interval '30 minutes')
      from octane_p0_trial.devices where device = p_device;
    if not found then
      raise insufficient_privilege;
    end if;
    return '{"ok":true}'::jsonb;
  end if;
  if headers ? 'x-octane-enroll' or not exists (select from octane_p0_trial.bindings where device = p_device) then
    raise insufficient_privilege;
  end if;
  if p_action = 'write' and p_value = 'https://example.invalid/octane-p0' then
    insert into octane_p0_trial.bookmarks (value) values (p_value) on conflict do nothing;
    return '{"ok":true}'::jsonb;
  end if;
  if p_action = 'revoke' and p_value is null then
    delete from octane_p0_trial.bindings where device = p_device;
    if not found then
      raise insufficient_privilege;
    end if;
    return '{"ok":true}'::jsonb;
  end if;
  if p_action = 'read' and p_value is null then
    return jsonb_build_object('value', (select value from octane_p0_trial.bookmarks));
  end if;
  raise insufficient_privilege;
end $$;
revoke all on function public.octane_p0_trial_v2(text, text, text) from public, anon;
grant execute on function public.octane_p0_trial_v2(text, text, text) to authenticated;
