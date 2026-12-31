-- 模拟可信管理流程已核实的账号和绑定，RPC 一律切换到普通角色。
insert into octane_sync.accounts values ('test_x', 'g1', 9007199254740993, 3);
insert into octane_sync.bindings values ('test_x', 'g1', 'a', 1, true);
insert into octane_sync.accounts values ('test_y', 'g1', 7, 0);
insert into octane_sync.bindings values ('test_y', 'g1', 'a', 1, true);
insert into octane_sync.accounts values ('test_unknown', 'g2', 5, 0);
insert into octane_sync.bindings values ('test_unknown', 'g2', 'a', 1, true);
insert into octane_sync.bindings values ('test_x', 'g1', 'b', 1, true);
insert into octane_sync.bindings values ('test_y', 'g1', 'revoked', 1, false);

set local session authorization test_x;
set local role authenticated;
do $$
begin
  if public.sync_status_v1(1, 'a', 'g1', '1') is distinct from
    '{"generation":"g1","head":"9007199254740993","floor":"3"}'::jsonb then
    raise exception '同一用户读取绑定状态失败，或水位精度丢失';
  end if;
end $$;

reset session authorization;
set local role anon;
do $$
begin
  if has_function_privilege('public.sync_status_v1(integer,text,text,text)', 'execute') then
    raise exception '匿名角色不应获得状态 RPC 的执行权';
  end if;
end $$;

reset role;
set local session authorization test_unknown;
set local role authenticated;
do $$
begin
  if public.sync_status_v1(1, 'a', 'g2', '1') is not null then
    raise exception '仅有登录角色而缺失可信邮箱状态的账号不能获得水位';
  end if;
end $$;

do $$
begin
  if exists (select from octane_sync.accounts) or exists (select from octane_sync.bindings) then
    raise exception '没有可信邮箱状态的角色在底表应不可见任何行';
  end if;
end $$;

reset session authorization;
set local session authorization test_y;
set local role authenticated;
do $$
begin
  if public.sync_status_v1(1, 'a', 'g1', '1') is distinct from
    '{"generation":"g1","head":"7","floor":"0"}'::jsonb then
    raise exception '同标识绑定应读取第二个账号自己的水位';
  end if;
  if public.sync_status_v1(1, 'revoked', 'g1', '1') is not null or
     public.sync_status_v1(1, 'b', 'g1', '1') is not null or
     public.sync_status_v1(1, 'a', 'g2', '1') is not null or
     public.sync_status_v1(1, 'a', 'g1', '2') is not null or
     public.sync_status_v1(2, 'a', 'g1', '1') is not null then
    raise exception '已撤销、跨账号或版本错配的请求均应返回空结果';
  end if;
  -- 调用者权限函数需要底表的 SELECT，必须另验网关不允许 HTTP 直表。
  if (select count(*) from octane_sync.accounts) <> 1 or
     (select count(*) from octane_sync.bindings) <> 1 then
    raise exception '可直接 SELECT 时，行策略仍须隔离其他账号';
  end if;
end $$;

do $$
begin
  if has_table_privilege('octane_sync.accounts', 'insert, update, delete, truncate') or
     has_table_privilege('octane_sync.bindings', 'insert, update, delete, truncate') then
    raise exception '普通角色不应拥有底表写入权限';
  end if;
  begin
    update octane_sync.accounts set head = 8;
    raise exception '普通角色直写必须由对象权限拒绝';
  exception when insufficient_privilege then
    null;
  end;
end $$;

-- 维护身份仅检验复合引用，不能代替普通用户验收。
reset session authorization;
do $$
begin
  begin
    insert into octane_sync.bindings values ('test_y', 'g2', 'b', 1);
    raise exception '不能将另一个账号的代次绑定给当前账号';
  exception when foreign_key_violation then
    null;
  end;
end $$;

rollback;
\echo D03 本地权限预演通过，已回滚。PostgreSQL :SERVER_VERSION_NAME
