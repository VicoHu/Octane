-- 仅探测当前会话可见的身份声明，不能据此授权业务操作。
create function public.octane_p0_access_v1() returns jsonb
language sql stable security invoker set search_path = pg_catalog
return case when auth.role() = 'authenticated' and auth.uid() ~ '[^[:space:]]' then
  jsonb_build_object(
    'hasOwner', true,
    'hasEmail', (auth.email() ~ '[^[:space:]]') is true,
    'emailVerified', (auth.jwt()->'email_verified' = 'true'::jsonb) is true
  )
end;
revoke all on function public.octane_p0_access_v1() from public, anon;
grant execute on function public.octane_p0_access_v1() to authenticated;
