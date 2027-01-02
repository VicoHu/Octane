import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { CloudCommand } from '@/entrypoints/background/cloudBase';
import { restrictCredentialStorage } from '@/services/sync/credentialStorage';
import { VaultLab } from './VaultLab';

export function CloudBaseSection() {
  const channel = useRef<BroadcastChannel | null>(null);
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    const bus = new BroadcastChannel('octane-p0-auth');
    channel.current = bus;
    const clear = () => setEpoch(value => value + 1);
    bus.onmessage = clear;
    document.addEventListener('visibilitychange', clear);
    document.addEventListener('freeze', clear);
    window.addEventListener('pagehide', clear);
    window.addEventListener('pageshow', clear);
    return () => {
      bus.close();
      document.removeEventListener('visibilitychange', clear);
      document.removeEventListener('freeze', clear);
      window.removeEventListener('pagehide', clear);
      window.removeEventListener('pageshow', clear);
    };
  }, []);
  return <AuthPanel key={epoch} invalidateOthers={() => channel.current?.postMessage('切换')} />;
}

function AuthPanel({ invalidateOthers }: { invalidateOthers: () => void }) {
  const origins = chrome.runtime.getManifest().optional_host_permissions;
  const offline = origins?.[0] === 'https://octane-p0.invalid/*';
  const [storageReady, setStorageReady] = useState<boolean>();
  useEffect(() => { void restrictCredentialStorage().then(setStorageReady); }, []);
  const [message, setMessage] = useState(offline ? '仅在本机使用' : '尚未检查本机登录状态');
  const [state, setState] = useState<{ sessionId: string; signedIn: boolean; needsRefresh?: boolean }>();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [flow, setFlow] = useState<'signIn' | 'signUp'>('signIn');
  const hasSession = state?.signedIn || state?.needsRefresh;
  const needsCode = flow !== 'signIn';

  async function send(command: CloudCommand, localOnly = false) {
    const { action } = command;
    if (action !== 'status') invalidateOthers();
    setBusy(true);
    setPassword('');
    setCode('');
    try {
      const reply = await chrome.runtime.sendMessage({ type: 'octane:p0', ...command });
      if (reply.error) {
        if (hasSession) setState(undefined);
        return setMessage(reply.error);
      }
      if (localOnly && !reply.signedIn && !reply.needsRefresh) return setMessage('本机未登录');
      if (reply.codeSent) {
        setFlow('signUp');
        return setMessage('已发送验证码，请检查测试邮箱');
      }
      setFlow('signIn');
      setState(action === 'signOut' ? undefined : reply);
      if (reply.signedIn || reply.needsRefresh) setEmail('');
      if (reply.needsRefresh) return setMessage('登录状态待刷新，仍可退出本机');
      if (action === 'signOut') return setMessage(reply.revoked ? '已退出当前会话' : '本机已退出，服务端撤销未确认');
      if (action === 'refresh') return setMessage('会话已刷新，尚未启用同步');
      setMessage(reply.signedIn ? '已登录，尚未启用同步' : '请使用测试账号登录');
    } catch {
      setMessage('未收到后台确认，请重新打开设置');
    } finally {
      setBusy(false);
    }
  }

  async function requestAccess() {
    const granted = origins && await chrome.permissions.request({ origins }).catch(() => false);
    if (!granted) return setMessage('未授权，可继续在本机使用');
    if (offline) return setMessage('离线包未连接云环境');
    await send({ action: 'status' });
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <p>本页仅供合成账号验证。腾讯云 CloudBase 使用邮箱鉴权，登录后默认不启用同步。</p>
      <p className="text-sm text-muted-foreground">{offline ? '离线权限演练' : '测试环境'} · {origins?.[0]}</p>
      {!state && <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !storageReady} onClick={requestAccess}>允许访问测试环境</Button>
        {!offline && <Button disabled={busy || !storageReady} variant="ghost" onClick={() => send({ action: 'status' }, true)}>查看本机登录状态</Button>}
      </div>}
      {state && hasSession && <div className="flex gap-2">
        <Button disabled={busy} onClick={() => send({ action: 'refresh', sessionId: state.sessionId })}>刷新会话</Button>
        <Button variant="ghost" disabled={busy} onClick={() => send({ action: 'signOut', sessionId: state.sessionId })}>退出本机</Button>
      </div>}
      {state && !hasSession && <>
        <Label htmlFor="p0-email">测试邮箱</Label>
        <Input id="p0-email" type="email" autoComplete="off" disabled={busy} value={email} onChange={e => {
          setEmail(e.target.value);
          setPassword('');
          setFlow('signIn');
          setCode('');
        }} />
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" disabled={busy || !email}
            onClick={() => send({ action: 'signupCode', sessionId: state.sessionId, email })}>发送注册验证码</Button>
          {!needsCode && <Button variant="ghost" disabled={busy || !email} onClick={() => {
            setPassword('');
            setFlow('signUp');
          }}>已有注册验证码</Button>}
        </div>
        <p className="text-sm text-muted-foreground">实验包暂不支持找回密码</p>
        {needsCode && <>
          <Label htmlFor="p0-code">邮箱验证码</Label>
          <Input disabled={busy} id="p0-code" value={code} maxLength={16} onChange={e => setCode(e.target.value)} />
        </>}
        <Label htmlFor="p0-password">账号密码</Label>
        <Input disabled={busy} id="p0-password" type="password" value={password} onChange={e => setPassword(e.target.value)} />
        <Button disabled={busy || !email || !password || (needsCode && !code)}
          onClick={() => send(flow === 'signIn'
            ? { action: flow, sessionId: state.sessionId, email, password }
            : { action: flow, sessionId: state.sessionId, email, password, code })}>
          {{ signIn: '登录', signUp: '注册并登录' }[flow]}
        </Button>
      </>}
      <p role="status">
        {storageReady === undefined ? '正在检查浏览器的凭据保护能力' : storageReady
          ? message
          : '当前浏览器无法保护登录凭据。请升级浏览器后再使用云登录与同步，仍可使用本机功能。'}
      </p>
      {offline && <VaultLab />}
    </div>
  );
}
