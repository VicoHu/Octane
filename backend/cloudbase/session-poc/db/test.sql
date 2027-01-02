-- 只适用于一次性本机库，合成 JWT 声明由 backend/tests/fixture.sql 提供。
-- 本地会话模拟 PostgREST 提供的请求头，真实 RPC 只读取网关注入的上下文。
create function pg_temp.call_trial(device text, proof text, action text, value text)
returns jsonb language plpgsql as $$
begin
  perform set_config('request.headers', jsonb_build_object(
    'x-octane-device', device, 'x-octane-proof', proof
  )::text, true);
  return public.octane_p0_trial_v1(device, action, value);
end $$;

create function pg_temp.expect_denied(device text, proof text, action text, value text default null)
returns void language plpgsql as $$
begin
  perform pg_temp.call_trial(device, proof, action, value);
  raise exception '设备或操作未授权，应返回 42501';
exception when insufficient_privilege then null;
end $$;
insert into octane_p0_trial.devices values
  ('c', 'y', encode(sha256(convert_to('proof-c', 'UTF8')), 'hex')),
  ('b', 'x', encode(sha256(convert_to('proof-b', 'UTF8')), 'hex')),
  ('a', 'x', encode(sha256(convert_to('proof-a', 'UTF8')), 'hex'));

set role authenticated;
do $$
begin
  if has_function_privilege('anon', 'public.octane_p0_trial_v1(text,text,text)', 'execute')
    or has_column_privilege('octane_p0_trial.devices', 'proof_hash', 'select')
    or has_table_privilege('octane_p0_trial.devices', 'insert, update, truncate')
    or has_table_privilege('octane_p0_trial.bookmarks', 'update, delete, truncate') then
    raise exception '匿名角色不能调用 RPC，普通角色不得获得额外权限或读取设备证明摘要';
  end if;
end $$;
set octane_test.claims = '{"role":"authenticated","sub":"x"}';
do $$
declare
  headers text;
begin
  foreach headers in array array[
    '', '{}', '{"x-octane-device":"a"}', '{"x-octane-proof":"proof-a"}'
  ] loop
    perform set_config('request.headers', headers, true);
    begin
      perform public.octane_p0_trial_v1('a', 'read', null);
      raise exception '缺少请求头不能调用 RPC';
    exception when invalid_parameter_value then null;
    end;
  end loop;
end $$;
do $$
begin
  if pg_temp.call_trial('a', 'proof-a', 'read', null) is distinct from '{"value":null}'::jsonb then
    raise exception '获准设备首次读取必须返回空书签';
  end if;
end $$;
select pg_temp.expect_denied('a', 'wrong', 'read');
select pg_temp.expect_denied('a', 'proof-b', 'read');

do $$
begin
  perform set_config('request.headers', '{"x-octane-device":"a","x-octane-proof":"proof-a"}', true);
  perform public.octane_p0_trial_v1('b', 'read', null);
  raise exception 'A 的完整请求头不能为 B 的请求授权';
exception when insufficient_privilege then null;
end $$;
select pg_temp.expect_denied('a', 'proof-a', 'write', 'https://example.invalid/other');
select pg_temp.expect_denied('a', 'proof-a', 'unknown');
set octane_test.claims = '{"role":"anon","sub":"x"}';
select pg_temp.expect_denied('a', 'proof-a', 'read');
set octane_test.claims = '{"role":"authenticated","sub":"x"}';

-- 旧快照不能用于判断最新撤销状态。
begin isolation level repeatable read;
select pg_temp.expect_denied('a', 'proof-a', 'read');
commit;

do $$
begin
  if pg_temp.call_trial('a', 'proof-a', 'write', 'https://example.invalid/octane-p0') is distinct from '{"ok":true}'::jsonb or
     pg_temp.call_trial('b', 'proof-b', 'read', null) is distinct from '{"value":"https://example.invalid/octane-p0"}'::jsonb then
    raise exception 'A 写入后同账号 B 应能读取合成书签';
  end if;
end $$;

set octane_test.claims = '{"role":"authenticated","sub":"y"}';
do $$
begin
  if pg_temp.call_trial('c', 'proof-c', 'read', null) is distinct from '{"value":null}'::jsonb then
    raise exception 'Y 的获准设备不得看到 X 的书签';
  end if;
  perform pg_temp.expect_denied('a', 'proof-a', 'read');
  perform pg_temp.expect_denied('a', 'proof-a', 'write', 'https://example.invalid/octane-p0');
  perform pg_temp.expect_denied('a', 'proof-a', 'revoke');
end $$;
set octane_test.claims = '{"role":"authenticated","sub":"x"}';

do $$
begin
  if exists (select from octane_p0_trial.bookmarks) or exists (select from octane_p0_trial.devices) then
    raise exception '调用结束后原角色不能继续直接读取底表';
  end if;
  begin
    insert into octane_p0_trial.bookmarks values ('x', 'https://example.invalid/octane-p0');
    raise exception '直接写入底表必须被行策略拒绝';
  exception when insufficient_privilege then null;
  end;
end $$;

do $$
begin
  if pg_temp.call_trial('a', 'proof-a', 'revoke', null) is distinct from '{"ok":true}'::jsonb then
    raise exception '撤销 A 应返回成功';
  end if;
  perform pg_temp.expect_denied('a', 'proof-a', 'read');
  perform pg_temp.expect_denied('a', 'proof-a', 'write', 'https://example.invalid/octane-p0');
  if pg_temp.call_trial('b', 'proof-b', 'read', null) is distinct from '{"value":"https://example.invalid/octane-p0"}'::jsonb then
    raise exception '撤销 A 不应影响同账号 B';
  end if;
end $$;

-- 仅在本机一次性夹具库中跨连接记录旧写入的结果。实际调用使用普通角色。
reset role;
create table p0_trust.write_result (result_code text not null);
create function p0_trust.old_write() returns void language plpgsql as $$
declare
  code text := '00000';
begin
  set local role authenticated;
  perform set_config('octane_test.claims', '{"role":"authenticated","sub":"x"}', true);
  perform set_config('request.headers', '{"x-octane-device":"b","x-octane-proof":"proof-b"}', true);
  begin
    perform public.octane_p0_trial_v1('b', 'write', 'https://example.invalid/octane-p0');
  exception when others then
    code := sqlstate;
  end;
  reset role;
  insert into p0_trust.write_result values (code);
end $$;

-- 主会话撤销 B，确认自己正在阻塞同一设备的旧写入后才提交。任一等待超时均失败。
set statement_timeout = '5s';
begin;
set local role authenticated;
select pg_temp.call_trial('b', 'proof-b', 'revoke', null);
reset role;
\! PGAPPNAME=trial-old-write PGOPTIONS='-c statement_timeout=10000' psql -Xq -v ON_ERROR_STOP=1 -d postgres -c 'select p0_trust.old_write()' </dev/null >/tmp/old-write.log 2>&1 &
do $$
begin
  loop
    perform pg_stat_clear_snapshot();
    exit when exists (
      select from pg_stat_activity
      where application_name = 'trial-old-write' and pg_backend_pid() = any(pg_blocking_pids(pid))
    );
    perform pg_sleep(0.01);
  end loop;
end $$;
commit;

do $$
declare
  code text;
begin
  loop
    select result_code into code from p0_trust.write_result;
    exit when found;
    perform pg_sleep(0.01);
  end loop;
  if code is distinct from '42501' then
    raise exception '撤销提交后旧写入应返回 42501，实际收到 %', code;
  end if;
end $$;
reset statement_timeout;
