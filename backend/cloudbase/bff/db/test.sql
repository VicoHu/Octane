-- 仅用离线合成身份和请求头，普通请求都在 authenticated 角色下执行。
set plpgsql.check_asserts = on;
create function pg_temp.request(device text, proof text, action text, enroll text default null, sample text default null)
returns jsonb language plpgsql as $$
begin
  perform set_config('request.headers', jsonb_strip_nulls(jsonb_build_object(
    'x-octane-device', device, 'x-octane-proof', proof, 'x-octane-enroll', enroll
  ))::text, true);
  return public.octane_p0_sync_v3(device, action, sample);
end $$;

create function pg_temp.deny(device text, proof text, action text, enroll text default null, sample text default null)
returns void language plpgsql as $$
begin
  perform pg_temp.request(device, proof, action, enroll, sample);
  raise exception '预期动作 % 被拒绝', action;
exception when insufficient_privilege then null;
end $$;

set role authenticated;
set octane_test.claims = '{"role":"authenticated","sub":"x","email":"x@example.invalid"}';
-- 夹具故意授予宽泛的默认权限。业务调用者只能按列访问，维护者才能设置摘要。
do $$
declare
  relation_name text;
  field text;
begin
  assert not has_schema_privilege('anon', 'octane_p0_bff', 'usage,create');
  assert not has_schema_privilege('octane_p0_bff', 'create');
  assert not has_function_privilege('anon', 'public.octane_p0_sync_v3(text,text,text)', 'execute');
  assert not has_function_privilege('anon', 'octane_p0_bff.headers()', 'execute');
  assert not (select prosecdef from pg_proc where oid = 'public.octane_p0_sync_v3(text,text,text)'::regprocedure);
  foreach relation_name in array array['octane_p0_bff.anchor', 'octane_p0_bff.bindings', 'octane_p0_bff.bookmarks'] loop
    assert row_security_active(relation_name);
    assert not has_table_privilege(relation_name, 'select,insert,update,delete,truncate,references,trigger');
    assert not has_any_column_privilege('anon', relation_name, 'select,insert,update,references');
  end loop;
  assert not has_any_column_privilege('octane_p0_bff.anchor', 'insert,update');
  assert not has_column_privilege('octane_p0_bff.anchor', 'enroll_hash', 'select');
  foreach field in array array['owner_id', 'email_hash', 'proof_hash', 'expires_at'] loop
    assert not has_column_privilege('octane_p0_bff.bindings', field, 'select,insert,update');
  end loop;
  assert not has_column_privilege('octane_p0_bff.bindings', 'state', 'insert');
  assert not has_column_privilege('octane_p0_bff.bindings', 'device', 'update');
  assert not has_column_privilege('octane_p0_bff.bookmarks', 'owner_id', 'select,insert,update');
  assert not has_any_column_privilege('octane_p0_bff.bookmarks', 'update');
end $$;
-- 未安装登记凭据摘要时默认关闭。
select pg_temp.deny('10000000-0000-4000-8000-000000000001', repeat('A', 43), 'enroll', repeat('E', 43));
reset role;
insert into octane_p0_bff.anchor (enroll_hash) values (sha256(convert_to(repeat('E', 43), 'UTF8')));
set role authenticated;
do $$
declare
  a text := '10000000-0000-4000-8000-000000000001';
  proof text := repeat('A', 43);
begin
  perform pg_temp.deny(a, proof, 'enroll');
  perform pg_temp.deny(a, proof, 'enroll', '');
  perform pg_temp.deny(a, proof, 'enroll', repeat('I', 43));
  assert pg_temp.request(a, proof, 'enroll', repeat('E', 43)) = '{"ok":true}'::jsonb;
end $$;

-- 仅有用户令牌、仅有登记头、匿名登录、缺失或空白身份都不能获得绑定。
do $$
declare
  d text := '20000000-0000-4000-8000-000000000002';
  proof text := repeat('I', 43);
  enroll text := repeat('E', 43);
  claims text;
begin
  perform pg_temp.deny(d, null, 'enroll', enroll);
  perform pg_temp.deny(d, '', 'enroll', enroll);
  perform pg_temp.deny(d, enroll, 'enroll', enroll);
  perform pg_temp.deny(d, repeat('I', 42) || '=', 'enroll', enroll);
  perform pg_temp.deny(d, repeat('I', 42) || 'B', 'enroll', enroll);
  perform pg_temp.deny('20000000-0000-1000-8000-000000000002', proof, 'enroll', enroll);
  perform pg_temp.deny('20000000-0000-4000-7000-000000000002', proof, 'enroll', enroll);
  perform pg_temp.deny(null, proof, 'enroll', enroll);
  perform pg_temp.deny(d, proof, 'enroll', enroll, '附带数据');
  foreach claims in array array[
    '{}', '{"sub":"x","email":"x@example.invalid"}',
    '{"role":"anon","sub":"x","email":"x@example.invalid"}',
    '{"role":"authenticated","email":"x@example.invalid"}',
    '{"role":"authenticated","sub":" ","email":"x@example.invalid"}',
    '{"role":"authenticated","sub":"anon","email":"x@example.invalid"}',
    '{"role":"authenticated","sub":"x","email":"x@example.invalid","is_anonymous":true}',
    '{"role":"authenticated","sub":"x"}',
    '{"role":"authenticated","sub":"x","email":"  "}'
  ] loop
    perform set_config('octane_test.claims', claims, true);
    perform pg_temp.deny(d, proof, 'enroll', enroll);
  end loop;
end $$;

-- 登记响应丢失后只允许原主体、原邮箱、原证明重试，不能替换绑定。
do $$
declare
  a text := '10000000-0000-4000-8000-000000000001';
  proof text := repeat('A', 43);
  enroll text := repeat('E', 43);
begin
  assert pg_temp.request(a, proof, 'enroll', enroll) = '{"ok":true}'::jsonb;
  perform pg_temp.deny(a, proof, 'enroll');
  perform pg_temp.deny(a, proof, 'enroll', repeat('I', 43));
  perform pg_temp.deny(a, repeat('I', 43), 'enroll', enroll);
  perform set_config('octane_test.claims', '{"role":"authenticated","sub":"x","email":"new@example.invalid"}', true);
  perform pg_temp.deny(a, proof, 'enroll', enroll);
  perform set_config('octane_test.claims', '{"role":"authenticated","sub":"y","email":"x@example.invalid"}', true);
  perform pg_temp.deny(a, proof, 'enroll', enroll);
end $$;

-- 每个设备分别确认；登记和确认都不产生业务数据，只有固定样本可以写入。
do $$
declare
  a text := '10000000-0000-4000-8000-000000000001';
  b text := '20000000-0000-4000-8000-000000000002';
  proof text := repeat('A', 43);
  other_proof text := repeat('I', 43);
  enroll text := repeat('E', 43);
  sample text := 'https://example.invalid/octane-p0';
begin
  perform pg_temp.deny(a, proof, 'read');
  perform pg_temp.deny(a, proof, 'write', null, sample);
  perform pg_temp.deny(a, proof, 'confirm', enroll);
  perform pg_temp.deny(a, proof, 'confirm', null, sample);
  perform pg_temp.deny(a, other_proof, 'confirm');
  assert pg_temp.request(a, proof, 'confirm') = '{"ok":true}'::jsonb;
  assert pg_temp.request(a, proof, 'read') = '{"value":null}'::jsonb;
  perform pg_temp.deny(a, proof, 'write');
  perform pg_temp.deny(a, proof, 'write', null, 'https://example.invalid/other');
  perform pg_temp.deny(a, proof, 'write', enroll, sample);
  perform pg_temp.deny(a, proof, 'read', enroll);
  perform pg_temp.deny(a, proof, 'read', '');
  perform pg_temp.deny(a, proof, 'read', null, sample);
  perform pg_temp.deny(a, proof, 'unknown');
  assert pg_temp.request(a, proof, 'write', null, sample) = '{"ok":true}'::jsonb;
  assert pg_temp.request(a, proof, 'write', null, sample) = '{"ok":true}'::jsonb;
  assert pg_temp.request(a, proof, 'enroll', enroll) = '{"ok":true}'::jsonb;
  assert pg_temp.request(a, proof, 'read') = jsonb_build_object('value', sample);
  assert pg_temp.request(b, other_proof, 'enroll', enroll) = '{"ok":true}'::jsonb;
  perform pg_temp.deny(b, other_proof, 'read');
  perform pg_temp.deny(b, other_proof, 'write', null, sample);
  assert pg_temp.request(b, other_proof, 'confirm') = '{"ok":true}'::jsonb;
  assert pg_temp.request(b, other_proof, 'read') = jsonb_build_object('value', sample);
end $$;

-- 撤销保留旧登记号，迟到的登记不能复活。重登使用新的内部登记号并重新确认。
do $$
declare
  a text := '10000000-0000-4000-8000-000000000001';
  b text := '20000000-0000-4000-8000-000000000002';
  c text := '30000000-0000-4000-8000-000000000003';
  proof text := repeat('A', 43);
  fresh text := repeat('M', 43);
  enroll text := repeat('E', 43);
  sample text := 'https://example.invalid/octane-p0';
begin
  perform pg_temp.deny(a, proof, 'revoke', enroll);
  perform pg_temp.deny(a, proof, 'revoke', null, sample);
  perform pg_temp.deny(a, fresh, 'revoke');
  assert pg_temp.request(a, proof, 'revoke') = '{"ok":true}'::jsonb;
  update octane_p0_bff.bindings set state = 'confirmed' where device = a;
  assert not found, '已撤销绑定不能直接恢复';
  assert not exists (select from octane_p0_bff.bookmarks);
  perform pg_temp.deny(a, proof, 'read');
  perform pg_temp.deny(a, proof, 'write', null, sample);
  perform pg_temp.deny(a, proof, 'confirm');
  perform pg_temp.deny(a, proof, 'enroll', enroll);
  perform pg_temp.deny(a, fresh, 'enroll', enroll);
  assert pg_temp.request(b, repeat('I', 43), 'read') = jsonb_build_object('value', sample);
  assert pg_temp.request(c, fresh, 'enroll', enroll) = '{"ok":true}'::jsonb;
  perform pg_temp.deny(c, fresh, 'read');
  assert pg_temp.request(c, fresh, 'confirm') = '{"ok":true}'::jsonb;
  assert pg_temp.request(c, fresh, 'read') = jsonb_build_object('value', sample);
end $$;

-- 不允许用早于撤销事务的快照读取。
begin isolation level repeatable read;
select pg_temp.deny('20000000-0000-4000-8000-000000000002', repeat('I', 43), 'read');
rollback;

-- 撤销事务尚未提交时，另一连接的旧写入必须等待，提交后只能收到 42501。
reset role;
create table p0_trust.write_result (code text not null);
create function p0_trust.pending_write() returns void language plpgsql as $$
declare
  b text := '20000000-0000-4000-8000-000000000002';
  result text := '00000';
begin
  set local role authenticated;
  perform set_config('octane_test.claims', '{"role":"authenticated","sub":"x","email":"x@example.invalid"}', true);
  perform set_config('request.headers', jsonb_build_object(
    'x-octane-device', b, 'x-octane-proof', repeat('I', 43)
  )::text, true);
  begin
    perform public.octane_p0_sync_v3(b, 'write', 'https://example.invalid/octane-p0');
  exception when others then
    result := sqlstate;
  end;
  reset role;
  insert into p0_trust.write_result values (result);
end $$;

set statement_timeout = '5s';
begin;
set local role authenticated;
select pg_temp.request('20000000-0000-4000-8000-000000000002', repeat('I', 43), 'revoke');
reset role;
\! PGAPPNAME=pending-write PGOPTIONS='-c statement_timeout=10000' psql -Xq -v ON_ERROR_STOP=1 -d postgres -c 'select p0_trust.pending_write()' </dev/null >/tmp/pending-write.log 2>&1 &
do $$
begin
  loop
    perform pg_stat_clear_snapshot();
    exit when exists (
      select from pg_stat_activity
      where application_name = 'pending-write' and pg_backend_pid() = any(pg_blocking_pids(pid))
    );
    if exists (select from p0_trust.write_result) then
      raise exception '旧写入未等待撤销提交';
    end if;
    perform pg_sleep(0.01);
  end loop;
end $$;
commit;
do $$
declare
  result text;
begin
  loop
    select code into result from p0_trust.write_result;
    exit when found;
    perform pg_sleep(0.01);
  end loop;
  assert result = '42501', '撤销后旧写入应返回 42501';
end $$;
reset statement_timeout;

-- 有效的 JWT 中即便带有邮箱标记，也不能单独访问 RPC 或通过底表写入。
set role authenticated;
set octane_test.claims = '{"role":"authenticated","sub":"x","email":"x@example.invalid","email_verified":true}';
do $$
declare
  c text := '30000000-0000-4000-8000-000000000003';
  sample text := 'https://example.invalid/octane-p0';
begin
  perform pg_temp.deny(c, null, 'read');
  perform pg_temp.deny(c, repeat('A', 43), 'write', null, sample);
  perform set_config('request.headers', '{}', true);
  assert not exists (select from octane_p0_bff.anchor);
  assert not exists (select from octane_p0_bff.bindings);
  assert not exists (select from octane_p0_bff.bookmarks);
  begin
    insert into octane_p0_bff.bindings (device) values (c);
    raise exception '仅有 JWT 时不允许插入设备';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into octane_p0_bff.bookmarks (value) values (sample);
    raise exception '仅有 JWT 时不允许直接插入书签';
  exception when insufficient_privilege then null;
  end;
  assert pg_temp.request(c, repeat('M', 43), 'enroll', repeat('E', 43)) = '{"ok":true}'::jsonb;
  assert not exists (select from octane_p0_bff.bookmarks);
  update octane_p0_bff.bindings set state = 'revoked' where device = c;
  assert not found, '登记头不允许直接更新设备状态';
  begin
    insert into octane_p0_bff.bookmarks (value) values (sample);
    raise exception '登记头不允许直接插入书签';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 主体变更和邮箱变更分别拒绝。新账号独立授权后仍看不到 X 的数据。
do $$
declare
  c text := '30000000-0000-4000-8000-000000000003';
  d text := '40000000-0000-4000-8000-000000000004';
  proof text := repeat('M', 43);
  other_proof text := repeat('Q', 43);
  claims text;
begin
  assert pg_temp.request(c, proof, 'read') = '{"value":"https://example.invalid/octane-p0"}'::jsonb;
  begin
    perform public.octane_p0_sync_v3(d, 'read', null);
    raise exception '请求头与参数中的设备号不匹配时应拒绝';
  exception when insufficient_privilege then null;
  end;
  foreach claims in array array[
    '{"role":"authenticated","sub":"x","email":"new@example.invalid"}',
    '{"role":"authenticated","sub":"y","email":"x@example.invalid"}',
    '{"role":"authenticated","sub":"x","email":"x@example.invalid","is_anonymous":true}'
  ] loop
    perform set_config('octane_test.claims', claims, true);
    perform pg_temp.deny(c, proof, 'read');
    perform pg_temp.deny(c, proof, 'write', null, 'https://example.invalid/octane-p0');
    perform pg_temp.deny(c, proof, 'revoke');
    assert not exists (select from octane_p0_bff.bookmarks);
  end loop;
  perform set_config('octane_test.claims', '{"role":"authenticated","sub":"y","email":"y@example.invalid"}', true);
  assert pg_temp.request(d, other_proof, 'enroll', repeat('E', 43)) = '{"ok":true}'::jsonb;
  assert pg_temp.request(d, other_proof, 'confirm') = '{"ok":true}'::jsonb;
  assert pg_temp.request(d, other_proof, 'read') = '{"value":null}'::jsonb;
end $$;

-- 夹具只调整时钟边界，所有请求仍以普通用户发起。重复登记不续期，到期后不恢复。
reset role;
do $$
declare
  c text := '30000000-0000-4000-8000-000000000003';
  proof text := repeat('M', 43);
  original timestamptz;
begin
  select expires_at into original from octane_p0_bff.bindings where device = c;
  assert original between clock_timestamp() + interval '29 minutes' and clock_timestamp() + interval '30 minutes';
  set local role authenticated;
  assert pg_temp.request(c, proof, 'enroll', repeat('E', 43)) = '{"ok":true}'::jsonb;
  reset role;
  assert original = (select expires_at from octane_p0_bff.bindings where device = c);
  update octane_p0_bff.bindings set expires_at = clock_timestamp() where device = c;
  set local role authenticated;
  perform pg_temp.deny(c, proof, 'read');
  perform pg_temp.deny(c, proof, 'write', null, 'https://example.invalid/octane-p0');
  perform pg_temp.deny(c, proof, 'confirm');
  perform pg_temp.deny(c, proof, 'enroll', repeat('E', 43));
end $$;
