-- 断网一次性 PostgreSQL 只用合成身份和模拟网关注入的请求头。
create function pg_temp.trial(device text, proof text, action text, enroll text default null, sample text default null)
returns jsonb language plpgsql as $$
begin
  perform set_config('request.headers', jsonb_strip_nulls(jsonb_build_object(
    'x-octane-device', device, 'x-octane-proof', rpad(proof, 43, 'A'),
    'x-octane-enroll', rpad(enroll, 43, 'A')
  ))::text, true);
  return public.octane_p0_trial_v2(device, action, sample);
end $$;

create function pg_temp.deny(device text, proof text, action text, enroll text default null, sample text default null)
returns void language plpgsql as $$
begin
  perform pg_temp.trial(device, proof, action, enroll, sample);
  raise exception '设备或动作应被拒绝';
exception when insufficient_privilege then null;
end $$;

insert into octane_p0_trial.devices (device, owner_id, enroll_hash)
select id, subject, encode(sha256(convert_to(rpad('grant-' || id, 43, 'A'), 'UTF8')), 'hex')
from (values ('a','x'), ('b','x'), ('c','y')) as seeded(id, subject);

set role authenticated;
set octane_test.claims = '{"role":"authenticated","sub":"x"}';
do $$
begin
  assert pg_temp.trial('a', 'one', 'activate', 'grant-a') = '{"ok":true}'::jsonb;
  assert pg_temp.trial('a', 'one', 'read') = '{"value":null}'::jsonb;
  assert pg_temp.trial('a', 'two', 'activate', 'grant-a') = '{"ok":true}'::jsonb;
  perform pg_temp.deny('a', 'one', 'read');
  assert pg_temp.trial('a', 'two', 'read') = '{"value":null}'::jsonb;
end $$;

do $$
declare
  sample text := 'https://example.invalid/octane-p0';
begin
  assert pg_temp.trial('a', 'two', 'write', null, sample) = '{"ok":true}'::jsonb;
  assert pg_temp.trial('a', 'two', 'write', null, sample) = '{"ok":true}'::jsonb;
  assert pg_temp.trial('a', 'two', 'read') = jsonb_build_object('value', sample);
end $$;

do $$
begin
  assert pg_temp.trial('a', 'two', 'revoke') = '{"ok":true}'::jsonb;
  perform pg_temp.deny('a', 'two', 'read');
  perform pg_temp.deny('a', 'two', 'write', null, 'https://example.invalid/octane-p0');
  assert pg_temp.trial('a', 'three', 'activate', 'grant-a') = '{"ok":true}'::jsonb;
  perform pg_temp.deny('a', 'two', 'revoke');
  assert pg_temp.trial('a', 'three', 'read') = '{"value":"https://example.invalid/octane-p0"}'::jsonb;
end $$;

-- 业务证明与登记证明不可混用，失败尝试也不得影响原有效绑定。
do $$
begin
  perform pg_temp.deny('a', 'grant-a', 'activate', 'grant-a');
  perform pg_temp.deny('a', 'bad!', 'activate', 'grant-a');
  perform pg_temp.deny('a', 'four', 'activate');
  perform pg_temp.deny('a', 'four', 'activate', 'three');
  perform pg_temp.deny('a', 'four', 'activate', 'grant-b');
  perform pg_temp.deny('a', 'three', 'read', 'grant-a');
  perform pg_temp.deny('a', 'three', 'write', null, 'https://example.invalid/other');
  perform pg_temp.deny('a', 'three', 'unknown');
  assert pg_temp.trial('a', 'three', 'read') = '{"value":"https://example.invalid/octane-p0"}'::jsonb;
end $$;

do $$
begin
  assert not has_function_privilege('anon', 'public.octane_p0_trial_v2(text,text,text)', 'execute');
  assert not has_any_column_privilege('octane_p0_trial.devices', 'insert, update');
  assert not has_table_privilege('octane_p0_trial.devices', 'delete, truncate');
  assert not has_column_privilege('octane_p0_trial.devices', 'enroll_hash', 'select');
  assert not has_column_privilege('octane_p0_trial.bindings', 'proof_hash', 'select');
  assert not has_column_privilege('octane_p0_trial.bindings', 'owner_id', 'insert, update');
  assert not has_column_privilege('octane_p0_trial.bookmarks', 'owner_id', 'insert, update');
  perform set_config('request.headers', '{}', true);
  assert not exists (select from octane_p0_trial.bookmarks);
  assert not exists (select from octane_p0_trial.bindings);
  assert not exists (select from octane_p0_trial.devices);
  begin
    insert into octane_p0_trial.bookmarks (value) values ('https://example.invalid/octane-p0');
    raise exception '缺少证明时应拒绝直接插入';
  exception when insufficient_privilege then null;
  end;
end $$;

set octane_test.claims = '{"role":"authenticated","sub":"y"}';
do $$
begin
  perform pg_temp.deny('a', 'four', 'activate', 'grant-a');
  perform pg_temp.deny('a', 'three', 'read');
  perform pg_temp.deny('a', 'three', 'write', null, 'https://example.invalid/octane-p0');
  perform pg_temp.deny('a', 'three', 'revoke');
  assert pg_temp.trial('c', 'another', 'activate', 'grant-c') = '{"ok":true}'::jsonb;
  assert pg_temp.trial('c', 'another', 'read') = '{"value":null}'::jsonb;
end $$;
set octane_test.claims = '{"role":"anon","sub":"x"}';
select pg_temp.deny('a', 'three', 'read');
select pg_temp.deny('a', 'four', 'activate', 'grant-a');
set octane_test.claims = '{"role":"authenticated","sub":"x"}';

-- 仅夹具控制器移动到期时间，普通请求不能自行续期。
reset role;
do $$
begin
  assert (select expires_at <= clock_timestamp() + interval '2 hours'
          from octane_p0_trial.devices where device = 'a');
  assert (select expires_at <= clock_timestamp() + interval '30 minutes'
          from octane_p0_trial.bindings where device = 'a');
end $$;
update octane_p0_trial.bindings set expires_at = clock_timestamp() where device = 'a';
update octane_p0_trial.devices set expires_at = clock_timestamp() where device = 'b';
set role authenticated;
do $$
begin
  perform pg_temp.deny('a', 'three', 'read');
  perform pg_temp.deny('b', 'new', 'activate', 'grant-b');
  assert pg_temp.trial('a', 'fresh', 'activate', 'grant-a') = '{"ok":true}'::jsonb;
  assert pg_temp.trial('a', 'fresh', 'read') = '{"value":"https://example.invalid/octane-p0"}'::jsonb;
end $$;

-- 重登持有事务锁。旧连接的写入必须先等待本事务，再按更新后的绑定判断。
reset role;
create table p0_trust.old_result (state text not null);
create function p0_trust.old_request() returns void language plpgsql as $$
declare
  result text := '00000';
begin
  set local role authenticated;
  perform set_config('octane_test.claims', '{"role":"authenticated","sub":"x"}', true);
  perform set_config('request.headers', jsonb_build_object(
    'x-octane-device', 'a', 'x-octane-proof', rpad('fresh', 43, 'A')
  )::text, true);
  begin
    perform public.octane_p0_trial_v2('a', 'write', 'https://example.invalid/octane-p0');
  exception when others then
    result := sqlstate;
  end;
  reset role;
  insert into p0_trust.old_result values (result);
end $$;

set statement_timeout = '5s';
begin;
set local role authenticated;
select pg_temp.trial('a', 'new-login', 'activate', 'grant-a');
reset role;
\! PGAPPNAME=old-request PGOPTIONS='-c statement_timeout=10000' psql -Xq -v ON_ERROR_STOP=1 -d postgres -c 'select p0_trust.old_request()' </dev/null >/tmp/old-request.log 2>&1 &
do $$
begin
  loop
    perform pg_stat_clear_snapshot();
    exit when exists (
      select from pg_stat_activity
      where application_name = 'old-request' and pg_backend_pid() = any(pg_blocking_pids(pid))
    );
    perform pg_sleep(0.01);
  end loop;
end $$;
commit;

do $$
declare
  result text;
begin
  loop
    select state into result from p0_trust.old_result;
    exit when found;
    perform pg_sleep(0.01);
  end loop;
  if result is distinct from '42501' then
    raise exception '重登提交后，旧证明的待处理写入应返回 42501，实际收到 %', result;
  end if;
end $$;
reset statement_timeout;
