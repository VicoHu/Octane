$ErrorActionPreference = 'Stop'
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$sql = @(
  Get-Content -LiteralPath (Join-Path $PSScriptRoot '../../../tests/fixture.sql') -Encoding utf8 -Raw
  'alter default privileges grant all on functions to anon, authenticated;'
  'alter default privileges grant all on schemas to public, anon, authenticated;'
  'commit;'
  'begin;'
  Get-Content -LiteralPath (Join-Path $PSScriptRoot 'up.sql') -Encoding utf8 -Raw
  'commit;'
  Get-Content -LiteralPath (Join-Path $PSScriptRoot 'test.sql') -Encoding utf8 -Raw
  'reset role;'
  'begin;'
  Get-Content -LiteralPath (Join-Path $PSScriptRoot 'down.sql') -Encoding utf8 -Raw
  'commit;'
  @'
do $$
begin
  assert to_regnamespace('octane_p0_bff') is null;
  assert to_regprocedure('public.octane_p0_sync_v3(text,text,text)') is null;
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
