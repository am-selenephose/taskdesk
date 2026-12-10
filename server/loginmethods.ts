// How a provider signs in: one list of methods per provider (`ProviderStatus.loginMethods`), which the add-provider
// wizard (web/ProviderWizard.tsx) and the provider rows show as choices. Each method is one of:
//   browser  a sign-in command in the app terminal that prints a link (opened for the person, a code pasted back)
//   device   the same, with a one-time code to type on any device (a server without a browser)
//   terminal a sign-in command the person runs in the app terminal themselves (an agent's own login prompt)
//   key      an API key typed into a field; it goes to the key store (Keychain, the kit's store, a shared server's token
//            store), never into an event, a log or a response. `keyName` is the name it is kept under.
// The flow follows T3 Code's ProviderAuthenticationSection and ACP's `authMethods` (MIT, github.com/pingdotgg/t3code).
// Pure: the commands come in resolved (providers.ts knows the binaries). `loginCommand` stays on the status for older
// clients. Tests: loginmethods.test.ts.
import { agentSpec, type AcpAgentSpec } from './acpagents.ts';

export type LoginMethodKind = 'terminal' | 'key' | 'browser' | 'device';
export type LoginMethod = {
  id: string;
  label: string;
  kind: LoginMethodKind;
  /** The command the app terminal runs (browser, device, terminal). */
  command?: string;
  /** The key store name the key goes under (kind key). */
  keyName?: string;
  /** One line under the method (when to pick it, what happens). */
  hint?: string;
  /** Where to get the key or read more. */
  link?: string;
};

/** An agent's own sign-in methods from its ACP `initialize` answer (newer agents: `methodId`, `type`, `args`, `vars`). */
export type AcpAuthMethod = { id: string; name: string; description?: string; type: 'agent' | 'terminal' | 'env_var'; args?: string[]; vars?: string[]; link?: string };

/** An API key an agent reads from its environment: a plain name that ends in _KEY or _TOKEN (never PATH, LD_*, …). */
export const ENV_KEY_NAME = /^[A-Z][A-Z0-9_]{0,59}_(KEY|TOKEN)$/;

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

/** The `authMethods` of an ACP `initialize` result, bounded and checked (an agent's text is never trusted as is). */
export function acpAuthMethods(init: unknown): AcpAuthMethod[] {
  const list = (init as { authMethods?: unknown })?.authMethods;
  if (!Array.isArray(list)) return [];
  const out: AcpAuthMethod[] = [];
  for (const m of list.slice(0, 8)) {
    if (!m || typeof m !== 'object') continue;
    const o = m as Record<string, unknown>;
    const id = text(o.methodId ?? o.id, 64);
    if (!id) continue;
    const type = o.type === 'terminal' || o.type === 'env_var' ? o.type : 'agent';
    const args = type === 'terminal' && Array.isArray(o.args) ? o.args.filter((a): a is string => typeof a === 'string' && /^[\w@%+=:,./-]{1,80}$/.test(a)).slice(0, 8) : undefined;
    const vars = type === 'env_var' && Array.isArray(o.vars) ? o.vars.map((v) => text((v as { name?: unknown })?.name, 64)).filter((n) => ENV_KEY_NAME.test(n)).slice(0, 4) : undefined;
    const link = typeof o.link === 'string' && /^https:\/\/[^\s"'<>]{1,300}$/.test(o.link) ? o.link : undefined;
    const description = text(o.description, 200);
    out.push({ id, name: text(o.name, 80) || id, type, ...(description ? { description } : {}), ...(args ? { args } : {}), ...(vars?.length ? { vars } : {}), ...(link ? { link } : {}) });
  }
  return out;
}

/** Where Taskdesk runs: `server` (no browser on this machine for a localhost callback), `shared` (several people:
 *  keys in the token store, agents through the run-as wrapper, which passes no agent key env). */
export type MethodPlace = { server: boolean; shared: boolean };
/** The resolved sign-in commands of one provider (providers.ts). */
export type MethodCommands = {
  /** Claude: the command per method (accounts.ts accountLoginCommand); missing on a server. */
  claude?: Partial<Record<'subscription' | 'console' | 'sso', string>>;
  /** Codex: its CLI, quoted. */
  codex?: string | null;
  /** Antigravity: its sign-in command. */
  agy?: string | null;
  /** ACP agent: its sign-in command (acpprobe.ts acpLoginCommand) and a quoted start for an ACP terminal method. */
  acp?: string | null;
  acpStart?: string | null;
  /** ACP agent: the methods its `initialize` named (the last probe). */
  acpAuth?: AcpAuthMethod[];
};

const quote = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`);

/** The sign-in methods of a provider, best first. */
export function loginMethodsOf(p: { kind: string; agent?: string; key?: string; keyless?: boolean }, place: MethodPlace, cmds: MethodCommands = {}): LoginMethod[] {
  if (p.kind === 'claude') {
    // A server's Claude accounts are added by an admin with a setup token (Team › Add account), not here.
    if (place.server) return [];
    const c = cmds.claude ?? {};
    return [
      { id: 'subscription', label: 'Claude account', kind: 'browser' as const, command: c.subscription, hint: 'Your Claude plan (Pro, Max, Team): sign in at claude.ai.' },
      { id: 'console', label: 'Anthropic Console', kind: 'browser' as const, command: c.console, hint: 'API billing of a Console organisation.' },
      { id: 'sso', label: 'Single sign-on', kind: 'browser' as const, command: c.sso, hint: 'Your company signs you in to Claude.' },
    ].filter((m) => m.command);
  }
  if (p.kind === 'codex') {
    const bin = cmds.codex;
    const out: LoginMethod[] = [];
    // ChatGPT's browser sign-in calls back to localhost: only where the browser and Codex are on one computer.
    if (bin && !place.server) out.push({ id: 'chatgpt', label: 'Sign in with ChatGPT', kind: 'browser', command: `${bin} login`, hint: 'Your ChatGPT plan, in the browser.' });
    if (bin) out.push({ id: 'device', label: 'ChatGPT with a device code', kind: 'device', command: `${bin} login --device-auth`, hint: 'A one-time code you type on any device.' });
    out.push({ id: 'key', label: 'OpenAI API key', kind: 'key', keyName: p.key || 'OPENAI_API_KEY', hint: 'Billed per use on your OpenAI organisation.', link: 'https://platform.openai.com/api-keys' });
    return out;
  }
  if (p.kind === 'antigravity') {
    const out: LoginMethod[] = [];
    if (cmds.agy) out.push({ id: 'google', label: 'Sign in with Google', kind: 'browser', command: cmds.agy, hint: 'Your Google account and its Google AI plan.' });
    // An agent key needs the agent's env, which the run-as wrapper does not pass on a shared server.
    if (!place.shared) out.push({ id: 'gemini-key', label: 'Gemini API key', kind: 'key', keyName: 'GEMINI_API_KEY', hint: 'A key from Google AI Studio, billed per use.', link: 'https://aistudio.google.com/apikey' });
    return out;
  }
  if (p.kind === 'openrouter')
    return [
      { id: 'oauth', label: 'Sign in with OpenRouter', kind: 'browser', hint: 'OpenRouter makes a key for Taskdesk in your browser.' },
      { id: 'key', label: 'OpenRouter API key', kind: 'key', keyName: p.key || 'OPENROUTER_API_KEY', hint: 'A key you made on openrouter.ai.', link: 'https://openrouter.ai/settings/keys' },
    ];
  if (p.kind === 'anthropic') return p.key && !p.keyless ? [{ id: 'key', label: 'API key', kind: 'key', keyName: p.key, hint: 'The key of this endpoint.' }] : [];
  if (p.kind === 'acp') {
    const spec = agentSpec(p.agent);
    if (!spec) return [];
    return acpMethods(spec, place, cmds);
  }
  // Local models (Ollama, LM Studio): nothing to sign in to.
  return [];
}

function acpMethods(spec: AcpAgentSpec, place: MethodPlace, cmds: MethodCommands): LoginMethod[] {
  const out: LoginMethod[] = [];
  if (cmds.acp) out.push({ id: 'login', label: `Sign in to ${spec.label}`, kind: 'terminal', command: cmds.acp, hint: spec.hint });
  for (const m of cmds.acpAuth ?? []) {
    if (m.type === 'terminal' && cmds.acpStart) {
      const command = [cmds.acpStart, ...(m.args ?? []).map(quote)].join(' ');
      if (!out.some((x) => x.command === command)) out.push({ id: `acp:${m.id}`, label: m.name, kind: 'terminal', command, ...(m.description ? { hint: m.description } : {}) });
    }
    if (m.type === 'env_var' && !place.shared)
      for (const v of m.vars ?? []) if (!out.some((x) => x.keyName === v)) out.push({ id: `acp:${m.id}:${v}`, label: m.name, kind: 'key', keyName: v, ...(m.description ? { hint: m.description } : {}), ...(m.link ? { link: m.link } : {}) });
  }
  if (spec.keyEnv && !place.shared && !out.some((x) => x.keyName === spec.keyEnv)) out.push({ id: 'key', label: `${spec.label} API key`, kind: 'key', keyName: spec.keyEnv, hint: `Kept as ${spec.keyEnv}; the agent reads it instead of a sign-in.`, ...(spec.docs ? { link: spec.docs } : {}) });
  return out;
}

/** The key names an agent provider may keep (its spec's and its own `authMethods`' env vars): `key` on an ACP or
 *  Antigravity provider is the env var the agent gets the key in, so only these. */
export function agentKeyNames(p: { kind: string; agent?: string }, acpAuth: AcpAuthMethod[] = []): string[] {
  if (p.kind === 'antigravity') return ['GEMINI_API_KEY'];
  if (p.kind !== 'acp') return [];
  const spec = agentSpec(p.agent);
  return [...new Set([spec?.keyEnv, ...acpAuth.flatMap((m) => (m.type === 'env_var' ? m.vars ?? [] : []))].filter((n): n is string => !!n && ENV_KEY_NAME.test(n)))];
}
