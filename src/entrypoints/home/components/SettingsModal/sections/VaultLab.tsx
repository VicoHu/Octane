import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { activateVault } from '@/services/sync/vault';

type Lab = {
  name: 'X' | 'Y';
  vault: Awaited<ReturnType<typeof activateVault>>;
  count: number;
  queued: number;
  confirmed: boolean;
};

export function VaultLab() {
  const [lab, setLab] = useState<Lab>();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const channel = useRef<BroadcastChannel | null>(null);
  const revision = useRef(0);

  useEffect(() => {
    const bus = new BroadcastChannel('octane-p0-lab');
    channel.current = bus;
    function clear() {
      revision.current++;
      setLab(undefined);
      setError('');
      setPassword('');
    }
    bus.onmessage = clear;
    document.addEventListener('visibilitychange', clear);
    return () => {
      bus.close();
      document.removeEventListener('visibilitychange', clear);
    };
  }, []);

  async function run(name: Lab['name'], action: 'open' | 'confirm' | 'save') {
    const current = revision.current;
    if (action === 'open') {
      setLab(undefined);
      channel.current?.postMessage('切换');
    }
    setError('');
    setBusy(true);
    setPassword('');
    try {
      const vault = action === 'open'
        ? await activateVault({ envId: 'offline', issuer: 'https://octane-p0.invalid', sub: name })
        : lab!.vault;
      if (action === 'confirm') await vault.confirm(['B', 'T', 'E']);
      if (action === 'save') await vault.saveSample('合成书签', password, name);
      const { records, scopes, outbox } = await vault.read();
      if (revision.current === current) {
        setLab({ name, vault, count: records.length, queued: outbox.length, confirmed: !!scopes.length });
      }
    } catch {
      if (revision.current !== current) return;
      setLab(undefined);
      setError('请重新选择资料库并核对实验主密码');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex w-full flex-col items-start gap-3">
      <h3>离线资料库演练</h3>
      <p>仅保存合成书签、待办和密文。确认后仅在本机排队，不会上传。</p>
      <div className="flex gap-2">
        {(['X', 'Y'] as const).map(name => (
          <Button key={name} variant="ghost" disabled={busy} onClick={() => run(name, 'open')}>模拟登录 {name}</Button>
        ))}
      </div>
      {lab && <>
        <p>{lab.name} · {lab.count} 条记录 · {lab.queued} 笔待传</p>
        {!lab.confirmed && <Button disabled={busy} onClick={() => run(lab.name, 'confirm')}>确认离线入队</Button>}
        <Label htmlFor="p0-master">实验主密码</Label>
        <Input id="p0-master" type="password" autoComplete="new-password" value={password} disabled={busy}
          placeholder="至少 12 个字符，请勿使用真实密码" onChange={e => setPassword(e.target.value)} />
        <Button variant="ghost" disabled={busy || password.length < 12}
          onClick={() => run(lab.name, 'save')}>保存合成样本</Button>
      </>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
