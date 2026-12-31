import { AuthError, authOrigin, createAuth } from '@/services/sync/auth';

type Sender = Pick<chrome.runtime.MessageSender, 'id' | 'url' | 'frameId'>;
const fields = {
  status: {},
  checkAccess: { sessionId: 36 },
  signOut: { sessionId: 36 },
  refresh: { sessionId: 36 },
  signIn: { sessionId: 36, email: 254, password: 1024 },
  signupCode: { sessionId: 36, email: 254 },
  signUp: { sessionId: 36, email: 254, password: 1024, code: 16 },
} as const;
export type CloudCommand = {
  [A in keyof typeof fields]: { action: A } & Record<keyof typeof fields[A], string>
}[keyof typeof fields];

function validCommand(value: unknown): value is CloudCommand {
  if (!value || typeof value !== 'object') return false;
  const data = value as Record<string, unknown>;
  if (data.type !== 'octane:p0' || typeof data.action !== 'string' || !Object.hasOwn(fields, data.action)) return false;
  const rules = Object.entries(fields[data.action as keyof typeof fields]);
  return Object.keys(data).length === rules.length + 2 && rules.every(([name, max]) => {
    const field = data[name];
    return typeof field === 'string' && field.length > 0 && field.length <= max;
  });
}

interface Session {
  deviceId: string;
  sessionId: string;
  sub?: string;
  refreshToken?: string;
}

async function execute(command: CloudCommand) {
  const origin = chrome.runtime.getManifest().optional_host_permissions?.[0];
  const key = 'octane-p0-session:' + origin;
  const { local, session } = chrome.storage;
  if (!local.setAccessLevel || !session.setAccessLevel) {
    return { error: '当前浏览器不能限制凭据访问，请升级后再登录' };
  }
  await Promise.all([local, session].map(area => area.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })));
  let state = (await local.get(key))[key] as Session | undefined;
  if (!state) {
    state = { deviceId: crypto.randomUUID(), sessionId: crypto.randomUUID() };
    await local.set({ [key]: state });
  }
  let previous = (await session.get(key))[key] as {
    sessionId: string; accessToken?: string; expiresAt?: number; email?: string; verificationId?: string;
  } | undefined;
  if (previous && (previous.sessionId !== state.sessionId ||
    (previous.accessToken && (previous.expiresAt ?? 0) <= Date.now()))) {
    await session.remove(key);
    previous = undefined;
  }
  if (command.action === 'status' && state.sub && !previous?.accessToken) {
    return { signedIn: false, needsRefresh: true, sessionId: state.sessionId };
  }
  if (command.action !== 'status') {
    const needsLogin = command.action === 'refresh' || command.action === 'signOut' || command.action === 'checkAccess';
    if (needsLogin !== !!state.sub || command.sessionId !== state.sessionId) return { error: '会话已变化，请重新打开设置' };
    const envId = origin && new URL(origin).hostname.split('.')[0];
    const publishableKey = import.meta.env.OCTANE_P0_KEY;
    if (command.action === 'signOut') {
      state = { deviceId: state.deviceId, sessionId: crypto.randomUUID() };
      await local.set({ [key]: state });
      await session.remove(key);
    }
    if (!publishableKey || !envId || origin !== authOrigin(envId) + '/*' ||
      !await chrome.permissions.contains({ origins: [origin] }).catch(() => false)) {
      if (command.action === 'signOut') return { signedIn: false, sessionId: state.sessionId, revoked: false };
      return { error: '请重新授权测试环境' };
    }
    const auth = createAuth({ envId, publishableKey }, state.deviceId);
    if (command.action === 'checkAccess') {
      if (!previous?.accessToken) return { error: '请先刷新会话' };
      return { evidence: await auth.checkAccess(previous.accessToken) };
    }
    if (command.action === 'signOut') {
      const revoked = previous?.sessionId === command.sessionId && !!previous.accessToken &&
        await auth.signOut(previous.accessToken).then(() => true, () => false);
      return { signedIn: false, sessionId: state.sessionId, revoked };
    }
    const started = Date.now();
    let result;
    if (command.action === 'signupCode') {
      const verificationId = await auth.sendCode(command.email);
      await session.set({ [key]: { verificationId, email: command.email, sessionId: state.sessionId } });
      return { codeSent: true };
    }
    if (command.action === 'signUp') {
      if (previous?.sessionId !== command.sessionId || !previous.verificationId ||
        previous.email !== command.email) {
        return { error: '请为当前邮箱重新获取验证码' };
      }
      result = await auth.signUp(command.email, command.password, previous.verificationId, command.code);
    } else if (command.action === 'refresh') {
      // 先使旧凭据失效，进程中断后不能重放可能已轮换的刷新令牌。
      await local.set({ [key]: { deviceId: state.deviceId, sessionId: crypto.randomUUID() } });
      await session.remove(key);
      result = state.refreshToken && await auth.refresh(state.refreshToken).catch(() => null);
      if (!result) return { error: '刷新未确认，请重新登录' };
      if (result.sub !== state.sub) return { error: '刷新身份不符，请重新登录' };
    } else {
      result = await auth.signIn(command.email, command.password);
    }
    const { accessToken, refreshToken, sub } = result;
    state = { ...state, sub, refreshToken, sessionId: crypto.randomUUID() };
    // 仅本地代号提交后才承认新会话，暂存凭据不可单独使用。
    await session.set({ [key]: { sessionId: state.sessionId, accessToken, expiresAt: started + result.expiresIn * 1000 } });
    try {
      await local.set({ [key]: state });
    } catch (error) {
      await session.remove(key);
      throw error;
    }
  }
  return { sessionId: state.sessionId, signedIn: !!state.sub };
}

let pending: Promise<unknown> = Promise.resolve();

export function handleCloudCommand(message: unknown, sender: Sender) {
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 ||
    sender.url !== chrome.runtime.getURL('/home.html')) return;
  if (!validCommand(message)) return;
  const result = pending.then(() => execute(message)).catch((error: unknown) => ({
    error: error instanceof AuthError ? error.message : '无法完成操作，请重新打开设置',
    sessionId: undefined,
  }));
  pending = result;
  return result;
}

// Chrome 116 必须同步返回 true，才能在异步处理后回复。
export function respondToCloudCommand(message: unknown, sender: Sender, reply: (result: unknown) => void) {
  const result = handleCloudCommand(message, sender);
  if (!result) return;
  void result.then(reply);
  return true;
}
