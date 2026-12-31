-- 仅适用于一次性空库。用会话身份模拟已验证的网关上下文，不接受请求体中的用户标识。
begin;
create role anon;
create role authenticated;
create role test_x;
create role test_y;
create role test_unknown;
grant authenticated to test_x, test_y, test_unknown;
create schema auth;
-- 仅由本地事务注入合成声明。水位测试未设置声明时沿用测试会话身份。
create function auth.jwt() returns jsonb language sql stable
  return nullif(current_setting('octane_test.claims', true), '')::jsonb;
create function auth.uid() returns text language sql stable
  return case when auth.jwt() is null then session_user::text else auth.jwt()->>'sub' end;
create function auth.role() returns text language sql stable return auth.jwt()->>'role';
create function auth.email() returns text language sql stable return auth.jwt()->>'email';
grant usage on schema auth to authenticated;

-- 仅模拟“可信服务已确认账号可用且邮箱已验证”，不假定 CloudBase 的 JWT 有该字段。
create schema p0_trust;
create function p0_trust.email_allowed() returns boolean language sql stable
  return case when session_user in ('test_x', 'test_y') then true end;
grant usage on schema p0_trust to authenticated;

-- 故意模拟宽松的继承授权，要求候选脚本显式收回。
alter default privileges grant all on tables to public, anon, authenticated;
