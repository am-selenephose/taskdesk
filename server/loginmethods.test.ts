// The sign-in methods per provider (loginmethods.ts): which ways each kind offers on a computer, a one-person server
// and a shared server, ACP `initialize.authMethods` read and bounded, and which key names an agent provider may keep.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENV_KEY_NAME, acpAuthMethods, agentKeyNames, loginMethodsOf } from './loginmethods.ts';
import { AGENTS } from './acpagents.ts';

const computer = { server: false, shared: false };
const single = { server: true, shared: false };
const shared = { server: true, shared: true };
const ids = (l: { id: string }[]) => l.map((m) => m.id);

test('Claude: claude.ai, Console, SSO on a computer; none on a server (an admin adds accounts there)', () => {
  const claude = { subscription: 'taskdesk account add', console: "'claude' auth login --console", sso: "'claude' auth login --sso" };
  const m = loginMethodsOf({ kind: 'claude' }, computer, { claude });
  assert.deepEqual(ids(m), ['subscription', 'console', 'sso']);
  assert.ok(m.every((x) => x.kind === 'browser' && x.command));
  assert.deepEqual(loginMethodsOf({ kind: 'claude' }, single, { claude }), []);
  // Claude Code not installed: no command, no method.
  assert.deepEqual(loginMethodsOf({ kind: 'claude' }, computer, { claude: {} }), []);
});

test('Codex: ChatGPT in the browser only on a computer, a device code everywhere, the API key', () => {
  const m = loginMethodsOf({ kind: 'codex', key: 'OPENAI_API_KEY' }, computer, { codex: '"/x/codex"' });
  assert.deepEqual(ids(m), ['chatgpt', 'device', 'key']);
  assert.equal(m[0].command, '"/x/codex" login');
  assert.equal(m[1].command, '"/x/codex" login --device-auth');
  assert.equal(m[1].kind, 'device');
  assert.equal(m[2].keyName, 'OPENAI_API_KEY');
  assert.deepEqual(ids(loginMethodsOf({ kind: 'codex' }, shared, { codex: '"/usr/local/bin/codex"' })), ['device', 'key']);
  // Not installed: only the key.
  assert.deepEqual(ids(loginMethodsOf({ kind: 'codex' }, computer, { codex: null })), ['key']);
});

test('Antigravity: Google sign-in; the Gemini API key only where the agent gets its env (not a shared server)', () => {
  assert.deepEqual(ids(loginMethodsOf({ kind: 'antigravity' }, computer, { agy: 'agy login' })), ['google', 'gemini-key']);
  assert.deepEqual(ids(loginMethodsOf({ kind: 'antigravity' }, single, { agy: 'agy login' })), ['google', 'gemini-key']);
  assert.deepEqual(ids(loginMethodsOf({ kind: 'antigravity' }, shared, { agy: 'agy login' })), ['google']);
  assert.equal(loginMethodsOf({ kind: 'antigravity' }, computer, {}).find((m) => m.id === 'gemini-key')?.keyName, 'GEMINI_API_KEY');
});

test('OpenRouter: the PKCE sign-in and a key; custom endpoints a key unless keyless; local models nothing', () => {
  assert.deepEqual(ids(loginMethodsOf({ kind: 'openrouter', key: 'OPENROUTER_API_KEY' }, computer)), ['oauth', 'key']);
  assert.deepEqual(ids(loginMethodsOf({ kind: 'anthropic', key: 'MY_GATEWAY_KEY' }, computer)), ['key']);
  assert.deepEqual(loginMethodsOf({ kind: 'anthropic', key: 'X_KEY', keyless: true }, computer), []);
  assert.deepEqual(loginMethodsOf({ kind: 'ollama' }, computer), []);
  assert.deepEqual(loginMethodsOf({ kind: 'lmstudio' }, computer), []);
});

test('ACP agents: their sign-in in a terminal, the agent\'s own methods, their key env (not on a shared server)', () => {
  const kiro = loginMethodsOf({ kind: 'acp', agent: 'kiro' }, computer, { acp: "'kiro-cli' 'login'", acpStart: "'kiro-cli' 'acp'" });
  assert.deepEqual(ids(kiro), ['login', 'key']);
  assert.equal(kiro[0].kind, 'terminal');
  assert.equal(kiro[1].keyName, 'KIRO_API_KEY');
  assert.deepEqual(ids(loginMethodsOf({ kind: 'acp', agent: 'kiro' }, shared, { acp: "'kiro-cli' 'login'" })), ['login']);
  const auth = acpAuthMethods({ authMethods: [{ methodId: 'cli', name: 'Log in', type: 'terminal', args: ['--login'] }, { id: 'key', name: 'API key', type: 'env_var', vars: [{ name: 'OPENCODE_API_KEY' }] }] });
  const oc = loginMethodsOf({ kind: 'acp', agent: 'opencode' }, computer, { acp: "'opencode' 'auth' 'login'", acpStart: "'opencode' 'acp'", acpAuth: auth });
  assert.deepEqual(oc.map((m) => [m.id, m.kind]), [['login', 'terminal'], ['acp:cli', 'terminal'], ['acp:key:OPENCODE_API_KEY', 'key']]);
  assert.equal(oc[1].command, "'opencode' 'acp' --login");
  assert.deepEqual(loginMethodsOf({ kind: 'acp', agent: 'nope' }, computer), []);
});

test('ACP authMethods: bounded, odd args and env names dropped, agent methods kept as agent', () => {
  const m = acpAuthMethods({
    authMethods: [
      { id: 'x', name: 'A'.repeat(200), type: 'terminal', args: ['--ok', '$(rm -rf /)', 'a b'] },
      { id: 'e', name: 'Env', type: 'env_var', vars: [{ name: 'LD_PRELOAD' }, { name: 'GOOD_API_KEY' }], link: 'javascript:alert(1)' },
      { id: 'g', name: 'Google', description: 'line\nbreak' },
      { name: 'no id' },
      'junk',
    ],
  });
  assert.equal(m.length, 3);
  assert.deepEqual(m[0].args, ['--ok']);
  assert.equal(m[0].name.length, 80);
  assert.deepEqual(m[1].vars, ['GOOD_API_KEY']);
  assert.equal(m[1].link, undefined);
  assert.equal(m[2].type, 'agent');
  assert.equal(m[2].description, 'line break');
  assert.deepEqual(acpAuthMethods(null), []);
  assert.deepEqual(acpAuthMethods({ authMethods: 'x' }), []);
});

test('agent key names: only the env vars the agent names, never PATH or the like', () => {
  assert.deepEqual(agentKeyNames({ kind: 'antigravity' }), ['GEMINI_API_KEY']);
  assert.deepEqual(agentKeyNames({ kind: 'acp', agent: 'kiro' }), ['KIRO_API_KEY']);
  assert.deepEqual(agentKeyNames({ kind: 'acp', agent: 'opencode' }, [{ id: 'k', name: 'k', type: 'env_var', vars: ['OPENCODE_API_KEY'] }]), ['OPENCODE_API_KEY']);
  assert.deepEqual(agentKeyNames({ kind: 'openrouter' }), []);
  for (const a of AGENTS) if (a.keyEnv) assert.match(a.keyEnv, ENV_KEY_NAME, a.id);
  for (const bad of ['PATH', 'LD_PRELOAD', 'NODE_OPTIONS', 'HOME', 'lower_key']) assert.doesNotMatch(bad, ENV_KEY_NAME);
});

test('every agent has docs for the wizard', () => {
  for (const a of AGENTS) assert.match(a.docs ?? '', /^https:\/\//, a.id);
});
