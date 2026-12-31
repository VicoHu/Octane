# 仅在无网络、无挂载的一次性容器中运行。SQL 读取失败便结束，不执行残缺脚本。
$ErrorActionPreference = 'Stop'
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$sql = 'fixture.sql', '../cloudbase/migrations/20261231210730_octane_identity_evidence.sql',
  'identity.test.sql', 'status.sql', 'status.test.sql' | ForEach-Object {
  Get-Content -LiteralPath (Join-Path $PSScriptRoot $_) -Encoding utf8 -Raw
}
$sql | podman run --rm -i --network none --pull=never --image-volume=ignore --user postgres `
  --entrypoint sh docker.io/library/postgres:18-bookworm -ec '
    initdb --no-sync -A trust -D /tmp/pg >/dev/null
    pg_ctl -D /tmp/pg -l /tmp/pg.log -w start >/dev/null
    exec psql -Xq -v ON_ERROR_STOP=1 -d postgres
  '
exit $LASTEXITCODE
