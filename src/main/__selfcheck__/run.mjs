// Self-check for the pure backend logic. Run: node src/main/__selfcheck__/run.mjs
// Node >= 23.6 strips TS types; this hook adds the missing ".ts" extension to relative imports.
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';

registerHooks({
  resolve(spec, ctx, next) {
    try { return next(spec, ctx); } catch (e) {
      if (spec.startsWith('.')) return next(spec + '.ts', ctx);
      throw e;
    }
  },
});

const p = await import('../pure.ts');
const { DEFAULT_SETTINGS } = await import('../../shared/ipc.ts');

// settings validation
assert.deepEqual(p.validateSettings(null), DEFAULT_SETTINGS);
assert.deepEqual(p.validateSettings({ language: 'fr', theme: 7, junk: 1 }), DEFAULT_SETTINGS);
const s = p.validateSettings({ language: 'ru', theme: 'light', permissionMode: 'plan', model: ' opus ', defaultProjectDir: 'C:\\proj',
  notifications: { error: false, taskFinished: 'yes' }, sound: { volume: 2, choice: 'custom', customPath: 'C:\\a.wav' } });
assert.equal(s.language, 'ru'); assert.equal(s.theme, 'light'); assert.equal(s.permissionMode, 'plan'); assert.equal(s.model, 'opus');
assert.equal(s.defaultProjectDir, 'C:\\proj');
assert.deepEqual(s.notifications, { taskFinished: true, permissionNeeded: true, error: false });
assert.equal(s.sound.volume, 0.6); assert.equal(s.sound.choice, 'custom'); assert.equal(s.sound.customPath, 'C:\\a.wav');
assert.equal(p.validateSettings({ defaultProjectDir: 'relative' }).defaultProjectDir, null);
assert.equal(p.validateSettings({ sound: { customPath: 'C:\\x.exe' } }).sound.customPath, null);
assert.equal(p.validateSettings({ permissionMode: 'dontAsk' }, s).permissionMode, 'plan', 'invalid falls back to base');

// exit codes
assert.equal(p.parseExitCode('Exit code 2\nboom'), 2);
assert.equal(p.parseExitCode('command failed, exit code: 127'), 127);
assert.equal(p.parseExitCode('no code here'), null);

// diff stats / kinds
assert.deepEqual(p.diffStats(null, 'a\nb\n'), { additions: 2, deletions: 0 });
assert.deepEqual(p.diffStats('a\nb\nc\n', 'a\nB\nc\nd\n'), { additions: 2, deletions: 1 });
assert.deepEqual(p.diffStats('x\n', null), { additions: 0, deletions: 1 });
assert.equal(p.fileKind(null, 'x'), 'created'); assert.equal(p.fileKind('x', null), 'deleted'); assert.equal(p.fileKind('x', 'y'), 'modified');
assert.match(p.unifiedDiff('src/a.ts', 'a\n', 'b\n'), /--- src\/a\.ts[\s\S]*-a\n\+b/);

// usage mapping
assert.equal(p.usageFromApi({ rate_limits_available: false, rate_limits: null, subscription_type: null }).available, false);
const u = p.usageFromApi({ rate_limits_available: true, rate_limits: { five_hour: { utilization: 42, resets_at: '2027-01-01T05:00:00Z' }, seven_day: null } }, 5);
assert.deepEqual(u, { available: true, fiveHour: { utilization: 42, resetsAt: '2027-01-01T05:00:00Z' }, weekly: null, source: 'usage_api', updatedAt: 5, reason: null });
const r = p.usageFromRateLimit(u, { status: 'allowed', rateLimitType: 'seven_day', utilization: 0.25, resetsAt: 1800000000 }, 9);
assert.deepEqual(r.weekly, { utilization: 25, resetsAt: new Date(1800000000 * 1000).toISOString() });
assert.deepEqual(r.fiveHour, u.fiveHour); assert.equal(r.source, 'rate_limit_event');
assert.equal(p.usageFromRateLimit(u, { rateLimitType: 'overage' }), null);
assert.equal(p.usageFromRateLimit(p.unavailableUsage('x'), { rateLimitType: 'five_hour' }).fiveHour.utilization, null);

// env filtering
const env = { PATH: 'p', CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'x', ANTHROPIC_BASE_URL: 'u', ANTHROPIC_AUTH_TOKEN: 't', CLAUDE_PID: '1', HOME: 'h', CLAUDE_CONFIG_DIR: 'keep' };
assert.deepEqual(p.childEnv(env), { PATH: 'p', HOME: 'h', CLAUDE_CONFIG_DIR: 'keep' });
assert.deepEqual(p.childEnv({ ...env, CLAUDECODE: undefined }), { ...env, CLAUDECODE: undefined });

// sessions list
const ss = p.sessionsFromSdk([{ sessionId: 'a', summary: 'sum', lastModified: 1 }, { sessionId: 'b', customTitle: 'T', summary: 's', lastModified: 5, cwd: 'C:\\x' }, { sessionId: 'c', summary: '', firstPrompt: 'hi', lastModified: 3 }, { junk: 1 }], 'C:\\d');
assert.deepEqual(ss.map((x) => [x.sessionId, x.title, x.cwd]), [['b', 'T', 'C:\\x'], ['c', 'hi', 'C:\\d'], ['a', 'sum', 'C:\\d']]);

// history
const h = p.historyFromMessages([
  { type: 'user', uuid: 'u0', parent_tool_use_id: null, isCompactSummary: true, is_meta: true, message: { role: 'user', content: 'This session is being continued…' } },
  { type: 'user', uuid: 'u1', parent_tool_use_id: null, message: { role: 'user', content: 'Fix it' } },
  { type: 'assistant', uuid: 'a1', parent_tool_use_id: null, message: { id: 'm1', content: [{ type: 'text', text: 'On it' }] } },
  { type: 'assistant', uuid: 'a2', parent_tool_use_id: null, message: { id: 'm1', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }] } },
  { type: 'user', uuid: 'u2', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: 'Exit code 1' }] } },
  { type: 'assistant', uuid: 'a3', parent_tool_use_id: 't1', message: { id: 'sub', content: [{ type: 'text', text: 'subagent' }] } },
  { type: 'user', uuid: 'u3', parent_tool_use_id: null, message: { role: 'user', content: '<command-name>/compact</command-name>\n<command-message>compact</command-message>\n<command-args>keep it short</command-args>' } },
  { type: 'user', uuid: 'u4', parent_tool_use_id: null, message: { role: 'user', content: '<local-command-stdout>Compacted</local-command-stdout>' } },
  { type: 'user', uuid: 'u5', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } },
  { type: 'assistant', uuid: 'a4', parent_tool_use_id: null, message: { id: 'm2', content: [{ type: 'text', text: 'A' }] } },
  { type: 'assistant', uuid: 'a5', parent_tool_use_id: null, message: { id: 'm2', content: [{ type: 'text', text: 'B' }] } },
]);
assert.deepEqual(h, [
  { kind: 'user', id: 'u1', text: 'Fix it' },
  { kind: 'assistant', id: 'm1', text: 'On it' },
  { kind: 'tool', id: 't1', name: 'Bash', input: { command: 'ls' }, isError: true, summary: 'Exit code 1' },
  { kind: 'user', id: 'u3', text: '/compact keep it short' },
  { kind: 'assistant', id: 'm2', text: 'A\n\nB' },
]);

// per-block user text: a typed block survives a prepended <system-reminder> block
assert.deepEqual(p.historyFromMessages([{ type: 'user', uuid: 'r1', parent_tool_use_id: null, message: { role: 'user', content: [
  { type: 'text', text: '<system-reminder>ctx</system-reminder>' }, { type: 'text', text: 'my question' }] } }]), [{ kind: 'user', id: 'r1', text: 'my question' }]);

// transcript chain across a compaction (file order, with a sidechain and non-chain entries)
const tr = [
  { type: 'user', uuid: 'a', parentUuid: null, message: { role: 'user', content: 'first prompt' } },
  { type: 'assistant', uuid: 'b', parentUuid: 'a', message: { id: 'm1', content: [{ type: 'text', text: 'first answer' }] } },
  { type: 'attachment', uuid: 'att', parentUuid: 'b' },
  { type: 'user', uuid: 's1', parentUuid: 'b', isSidechain: true, message: { role: 'user', content: 'side' } },
  { type: 'custom-title', title: 'x' },
  { type: 'system', subtype: 'compact_boundary', uuid: 'c', parentUuid: null, logicalParentUuid: 'att' },
  { type: 'user', uuid: 'd', parentUuid: 'c', isCompactSummary: true, isMeta: true, message: { role: 'user', content: 'This session is being continued…' } },
  { type: 'user', uuid: 'e', parentUuid: 'd', message: { role: 'user', content: 'after compact' } },
  { type: 'assistant', uuid: 'f', parentUuid: 'e', message: { id: 'm2', content: [{ type: 'text', text: 'ok' }] } },
];
assert.deepEqual(p.historyFromMessages(p.chainFromTranscript(tr)), [
  { kind: 'user', id: 'a', text: 'first prompt' },
  { kind: 'assistant', id: 'm1', text: 'first answer' },
  { kind: 'compact', id: 'c' },
  { kind: 'user', id: 'e', text: 'after compact' },
  { kind: 'assistant', id: 'm2', text: 'ok' },
]);
assert.deepEqual(p.chainFromTranscript([]), []);
assert.deepEqual(p.modelsFromSdk([{ value: 'opus', displayName: 'Opus', description: 'd' }, { junk: 1 }]), [{ value: 'opus', displayName: 'Opus', description: 'd' }]);
assert.equal(p.validateSettings({ lastProjectDir: 'C:\\p' }).lastProjectDir, 'C:\\p');
assert.equal(p.validateSettings({ lastProjectDir: 5 }).lastProjectDir, null);

// context
const c = p.contextFromApi({ totalTokens: 30000, maxTokens: 200000, percentage: 15, model: 'm', categories: [
  { name: 'Messages', tokens: 100, kind: 'used' }, { name: 'Free', tokens: 9e4, kind: 'free' }, { name: 'System', tokens: 5000, kind: 'used' }, { name: 'Buffer', tokens: 3000, kind: 'buffer' }, { name: 'Def', tokens: 9, kind: 'deferred' }] }, 7);
assert.deepEqual(c, { usedTokens: 30000, maxTokens: 200000, percentage: 15, model: 'm', updatedAt: 7, categories: [
  { name: 'System', tokens: 5000, kind: 'used' }, { name: 'Buffer', tokens: 3000, kind: 'buffer' }, { name: 'Messages', tokens: 100, kind: 'used' }] });
assert.equal(p.contextFromApi({}), null);

// commands
assert.deepEqual(p.commandsFromSdk([{ name: '/compact', description: 'd', argumentHint: '<x>' }, { name: 'plugin', description: '', argumentHint: '', aliases: ['plugins'], builtin: true }, {}]), [
  { name: 'compact', description: 'd', argumentHint: '<x>', aliases: [], builtin: false },
  { name: 'plugin', description: '', argumentHint: '', aliases: ['plugins'], builtin: true }]);

// activity phases
let act = p.activityStep(null, { type: 'message_start', message: {} }, 1);
assert.deepEqual(act, { phase: 'waiting', tool: null, chars: 0, since: 1 });
act = p.activityStep(act, { type: 'content_block_start', content_block: { type: 'thinking' } }, 2);
act = p.activityStep(act, { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'hmm…' } }, 3);
assert.deepEqual(act, { phase: 'thinking', tool: null, chars: 4, since: 2 });
act = p.activityStep(act, { type: 'content_block_start', content_block: { type: 'tool_use', name: 'Write' } }, 4);
act = p.activityStep(act, { type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: '{"file_' } }, 5);
act = p.activityStep(act, { type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: 'path":1}' } }, 6);
assert.deepEqual(act, { phase: 'writing', tool: 'Write', chars: 15, since: 4 });
const same = p.activityStep(act, { type: 'content_block_stop' }, 7);
assert.equal(same, act, 'unrelated events keep the same object');
act = p.activityStep(act, { type: 'content_block_start', content_block: { type: 'text' } }, 8);
act = p.activityStep(act, { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Done' } }, 9);
assert.deepEqual(act, { phase: 'responding', tool: null, chars: 4, since: 8 });
assert.equal(p.activityStep(act, { type: 'message_start' }, 10).phase, 'waiting');

console.log('selfcheck OK');
