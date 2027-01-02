# 仅向一次性、离线的本机 PostgreSQL 提交合成夹具，不使用宿主数据库。
$ErrorActionPreference = 'Stop'
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$sql = @(
  Get-Content -LiteralPath (Join-Path $PSScriptRoot '../../../tests/fixture.sql') -Encoding utf8 -Raw
  'commit;'
  'begin;'
  Get-Content -LiteralPath (Join-Path $PSScriptRoot '../../migrations/20270102141201_octane_recovery_trial.sql') -Encoding utf8 -Raw
  'commit;'
  Get-Content -LiteralPath (Join-Path $PSScriptRoot 'recovery.sql') -Encoding utf8 -Raw
  'reset role;'
  'begin;'
  Get-Content -LiteralPath (Join-Path $PSScriptRoot '../../migrations/20270102141202_remove_octane_recovery_trial.sql') -Encoding utf8 -Raw
  'commit;'
  @'
do $$
begin
  assert to_regnamespace('octane_p0_trial') is null;
  assert to_regprocedure('public.octane_p0_trial_v2(text,text,text)') is null;
end $$;
select current_setting('server_version');
'@
)
$sql | podman run --rm -i --network none --pull=never --image-volume=ignore --user postgres `
  --entrypoint sh docker.io/library/postgres:18-bookworm -ec '
    initdb --no-sync -A trust -D /tmp/pg >/dev/null
    pg_ctl -D /tmp/pg -l /tmp/pg.log -w start >/dev/null
    exec psql -Xq -v ON_ERROR_STOP=1 -d postgres
  '
exit $LASTEXITCODE
