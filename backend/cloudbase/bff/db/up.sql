-- 仅用于离线 P0 评审，尚未进入 CloudBase 迁移清单。整份脚本须在一个事务内执行。
create schema octane_p0_bff;
revoke all on schema octane_p0_bff from public, anon, authenticated;
grant usage on schema octane_p0_bff to authenticated;

-- 身份只取网关验证的 auth.*。请求头仅承载独立的 BFF 凭据。
create function octane_p0_bff.headers() returns jsonb
language sql stable security invoker set search_path = pg_catalog
return coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}');
revoke all on function octane_p0_bff.headers() from public, anon, authenticated;
grant execute on function octane_p0_bff.headers() to authenticated;

-- 维护者在受控环境计算登记凭据（32 字节随机数的无填充 base64url 文本）的 UTF-8 SHA-256，
-- 只向 anchor(enroll_hash) 写入 32 字节摘要。默认空表拒绝开户，禁止把原值写到 SQL 或日志。
-- BFF 在线核对主体、邮箱并完成官方验码后才附登记头。
create table octane_p0_bff.anchor (
  enabled boolean primary key default true check (enabled),
  enroll_hash bytea not null check (octet_length(enroll_hash) = 32)
);
revoke all on octane_p0_bff.anchor from public, anon, authenticated;
grant select (enabled) on octane_p0_bff.anchor to authenticated;
alter table octane_p0_bff.anchor enable row level security;
create policy can_enroll on octane_p0_bff.anchor for select to authenticated using (
  octane_p0_bff.headers()->>'x-octane-enroll' ~ '^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$'
  and octane_p0_bff.headers()->>'x-octane-proof' <> octane_p0_bff.headers()->>'x-octane-enroll'
  and enroll_hash = sha256(convert_to(octane_p0_bff.headers()->>'x-octane-enroll', 'UTF8'))
);

create table octane_p0_bff.bindings (
  device text primary key,
  owner_id text not null default auth.uid()::text,
  email_hash bytea not null default sha256(convert_to(auth.email(), 'UTF8')),
  proof_hash bytea not null default sha256(convert_to(octane_p0_bff.headers()->>'x-octane-proof', 'UTF8')),
  expires_at timestamptz not null default clock_timestamp() + interval '30 minutes',
  state text not null default 'pending' check (state in ('pending', 'confirmed', 'revoked'))
);
revoke all on octane_p0_bff.bindings from public, anon, authenticated;
grant insert (device) on octane_p0_bff.bindings to authenticated;
grant select (device, state), update (state) on octane_p0_bff.bindings to authenticated;
alter table octane_p0_bff.bindings enable row level security;
-- 限制性策略同时检查读取行与写入后的行。邮箱摘要仅作当前主体绑定，不证明已验码。
create policy bound_request on octane_p0_bff.bindings as restrictive to authenticated using (
  auth.role() = 'authenticated' and auth.uid()::text ~ '[^[:space:]]'
  and auth.uid()::text not in ('anon', 'anonymous') and auth.email() ~ '[^[:space:]]'
  and (not (auth.jwt() ? 'is_anonymous') or auth.jwt()->'is_anonymous' = 'false'::jsonb)
  and owner_id = auth.uid()::text and email_hash = sha256(convert_to(auth.email(), 'UTF8'))
  and device = octane_p0_bff.headers()->>'x-octane-device'
  and device ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  and octane_p0_bff.headers()->>'x-octane-proof' ~ '^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$'
  and proof_hash = sha256(convert_to(octane_p0_bff.headers()->>'x-octane-proof', 'UTF8'))
  and expires_at > clock_timestamp()
);
create policy enroll_binding on octane_p0_bff.bindings for insert to authenticated with check (
  exists (select from octane_p0_bff.anchor)
);
-- UPDATE 的新行也受 SELECT 策略约束。撤销后仅能核对本次登记的状态，不能再更新或读取书签。
create policy see_binding on octane_p0_bff.bindings for select to authenticated using (
  not (octane_p0_bff.headers() ? 'x-octane-enroll') or exists (select from octane_p0_bff.anchor)
);
create policy change_binding on octane_p0_bff.bindings for update to authenticated using (
  state <> 'revoked' and not (octane_p0_bff.headers() ? 'x-octane-enroll')
) with check (state in ('confirmed', 'revoked'));

create table octane_p0_bff.bookmarks (
  owner_id text primary key default auth.uid()::text,
  value text not null check (value = 'https://example.invalid/octane-p0')
);
revoke all on octane_p0_bff.bookmarks from public, anon, authenticated;
grant select (value), insert (value) on octane_p0_bff.bookmarks to authenticated;
alter table octane_p0_bff.bookmarks enable row level security;
create policy own_bookmark on octane_p0_bff.bookmarks to authenticated using (
  owner_id = auth.uid()::text and not (octane_p0_bff.headers() ? 'x-octane-enroll')
  and exists (select from octane_p0_bff.bindings where state = 'confirmed')
);

create function public.octane_p0_sync_v3(p_device text, p_action text, p_value text)
returns jsonb language plpgsql security invoker set search_path = pg_catalog
as $$
begin
  if current_setting('transaction_isolation') <> 'read committed' or p_device is null
     or octane_p0_bff.headers()->>'x-octane-device' is distinct from p_device then
    raise insufficient_privilege;
  end if;
  -- 同一登记号按事务串行，等待结束后用新快照检查权限。
  perform pg_advisory_xact_lock(hashtextextended(p_device, 0));
  if p_action = 'enroll' and p_value is null then
    insert into octane_p0_bff.bindings (device) values (p_device) on conflict do nothing;
    if exists (select from octane_p0_bff.bindings where device = p_device and state <> 'revoked') then
      return '{"ok":true}'::jsonb;
    end if;
  end if;
  if octane_p0_bff.headers() ? 'x-octane-enroll' then
    raise insufficient_privilege;
  end if;
  if p_action in ('confirm', 'revoke') and p_value is null then
    update octane_p0_bff.bindings set state = case p_action when 'confirm' then 'confirmed' else 'revoked' end
      where device = p_device;
    if found then
      return '{"ok":true}'::jsonb;
    end if;
  end if;
  if not exists (select from octane_p0_bff.bindings where device = p_device and state = 'confirmed') then
    raise insufficient_privilege;
  end if;
  if p_action = 'read' and p_value is null then
    return jsonb_build_object('value', (select value from octane_p0_bff.bookmarks));
  end if;
  if p_action = 'write' and p_value = 'https://example.invalid/octane-p0' then
    insert into octane_p0_bff.bookmarks (value) values (p_value) on conflict do nothing;
    return '{"ok":true}'::jsonb;
  end if;
  raise insufficient_privilege;
end $$;
revoke all on function public.octane_p0_sync_v3(text, text, text) from public, anon, authenticated;
grant execute on function public.octane_p0_sync_v3(text, text, text) to authenticated;
