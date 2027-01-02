set local role authenticated;
set local octane_test.claims = '{"role":"authenticated","sub":"x","email":"x@example.invalid","email_verified":true}';
do $$
begin
  if public.octane_p0_access_v1() is distinct from
    '{"hasOwner":true,"hasEmail":true,"emailVerified":true}'::jsonb then
    raise exception '身份探针只能返回三个布尔值';
  end if;
end $$;

set local octane_test.claims = '{"role":"authenticated","sub":"x","user_metadata":{"email_verified":true}}';
do $$
begin
  if public.octane_p0_access_v1() is distinct from
    '{"hasOwner":true,"hasEmail":false,"emailVerified":false}'::jsonb then
    raise exception '缺失邮箱和顶层验证标记时应返回假，不使用可编辑资料';
  end if;
end $$;

do $$
declare
  claims text;
begin
  foreach claims in array array[
    '{"role":"anon","sub":"x"}', '{"role":"service_role","sub":"x"}', '{"sub":"x"}',
    '{"role":"authenticated"}', '{"role":"authenticated","sub":""}', '{"role":"authenticated","sub":" "}'
  ] loop
    perform set_config('octane_test.claims', claims, true);
    if public.octane_p0_access_v1() is not null then
      raise exception '角色不匹配或主体为空时探针必须返回空结果';
    end if;
  end loop;
end $$;

set local octane_test.claims = '{"role":"authenticated","sub":"x","email":"\t","email_verified":"true"}';
do $$
begin
  if public.octane_p0_access_v1() is distinct from
    '{"hasOwner":true,"hasEmail":false,"emailVerified":false}'::jsonb then
    raise exception '空白邮箱与字符串验证标记不应作为证据';
  end if;
end $$;

reset role;
reset octane_test.claims;

set local role anon;
do $$
begin
  if has_function_privilege('public.octane_p0_access_v1()', 'execute') then
    raise exception '匿名角色不能调用身份探针';
  end if;
end $$;
reset role;
