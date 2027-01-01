// Drives Session's message/hook handlers with synthetic SDK data (no CLI, no model).
// Run: node src/main/__selfcheck__/session.mjs
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === 'electron') return { url: 'data:text/javascript,export const app=undefined,Notification=undefined,BrowserWindow=undefined;', shortCircuit: true };
    try { return next(spec, ctx); } catch (e) { if (spec.startsWith('.')) return next(spec + '.ts', ctx); throw e; }
  },
});
const { Session } = await import('../session.ts');
const { DEFAULT_SETTINGS } = await import('../../shared/ipc.ts');

const ev = [];
const s = new Session((e) => ev.push(e), () => DEFAULT_SETTINGS);
const dir = mkdtempSync(join(tmpdir(), 'archangel-selfcheck-'));
const base = { session_id: 'x', transcript_path: '', cwd: dir };
const last = (type) => ev.filter((e) => e.type === type).at(-1);

// api_retry → retry, cleared once by the next stream output
s.handle({ type: 'system', subtype: 'api_retry', attempt: 2, max_retries: 10, retry_delay_ms: 1200, error: 'server_error', error_status: 503 });
assert.deepEqual(ev.at(-1), { type: 'retry', attempt: 2, maxRetries: 10, delayMs: 1200, error: 'server_error', status: 503 });
s.handle({ type: 'system', subtype: 'api_retry', attempt: 3, max_retries: 10, retry_delay_ms: 2400, error: 'unknown', error_status: null });
assert.equal(ev.at(-1).status, null);
s.handle({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'message_start', message: { id: 'm0' } } });
assert.deepEqual(ev.at(-1), { type: 'retry_cleared' });
s.handle({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'message_start', message: { id: 'm0' } } });
assert.equal(ev.filter((e) => e.type === 'retry_cleared').length, 1, 'cleared only once');
const { alertFor } = await import('../notify.ts');
assert.equal(alertFor({ type: 'retry', attempt: 1, maxRetries: 1, delayMs: 0, error: 'x', status: null }), null, 'retry never notifies');
assert.equal(alertFor({ type: 'result', ok: false, text: 'Interrupted by user.', costUsd: 0, durationMs: 0 }), null, 'user stop never notifies');
assert.equal(alertFor({ type: 'result', ok: false, text: 'boom', costUsd: 0, durationMs: 0 }), 'error');

// streaming + assistant text
s.handle({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'message_start', message: { id: 'm1' } } });
s.handle({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hel' } } });
assert.deepEqual(last('text_delta'), { type: 'text_delta', messageId: 'm1', text: 'Hel' });
s.handle({ type: 'assistant', parent_tool_use_id: null, message: { id: 'm1', content: [{ type: 'text', text: 'Hello' }] } });
assert.equal(last('assistant_text').text, 'Hello');

// Bash: success via hook, failure via failure hook, fallback via tool_result, denial via canUseTool
const bash = (id, command) => s.handle({ type: 'assistant', parent_tool_use_id: null, message: { id: 'm2', content: [{ type: 'tool_use', id, name: 'Bash', input: { command, description: 'd' } }] } });
bash('b1', 'echo hi');
assert.equal(last('command').entry.status, 'running');
await s.postHook({ ...base, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'b1', tool_input: { command: 'echo hi' }, tool_response: { stdout: 'hi\n', stderr: '', interrupted: false } });
assert.deepEqual({ ...last('command').entry, startedAt: 0 }, { id: 'b1', command: 'echo hi', description: 'd', startedAt: 0, status: 'done', stdout: 'hi\n', stderr: '', exitCode: 0 });
bash('b2', 'false');
await s.failHook({ ...base, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_use_id: 'b2', tool_input: { command: 'false' }, error: 'Exit code 1\nnope' });
assert.equal(last('command').entry.status, 'failed'); assert.equal(last('command').entry.exitCode, 1); assert.equal(last('command').entry.stderr, 'Exit code 1\nnope');
bash('b3', 'ls');
s.handle({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'b3', is_error: true, content: [{ type: 'text', text: 'Exit code 2\nx' }] }] } });
assert.equal(last('tool_result').summary, 'Exit code 2\nx'); assert.equal(last('command').entry.exitCode, 2);
// PowerShell: BashOutput-like response, and an unknown shape that falls back to tool_result
const ps = (id, command) => s.handle({ type: 'assistant', parent_tool_use_id: null, message: { id: 'm3', content: [{ type: 'tool_use', id, name: 'PowerShell', input: { command } }] } });
ps('p1', 'echo hi');
await s.postHook({ ...base, hook_event_name: 'PostToolUse', tool_name: 'PowerShell', tool_use_id: 'p1', tool_input: { command: 'echo hi' }, tool_response: { stdout: 'hi', stderr: '', interrupted: false } });
assert.deepEqual([last('command').entry.status, last('command').entry.stdout, last('command').entry.exitCode], ['done', 'hi', 0]);
ps('p2', 'dir');
await s.postHook({ ...base, hook_event_name: 'PostToolUse', tool_name: 'PowerShell', tool_use_id: 'p2', tool_input: { command: 'dir' }, tool_response: { output: 'x' } });
assert.equal(last('command').entry.status, 'running');
s.handle({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'p2', content: 'a.txt' }] } });
assert.deepEqual([last('command').entry.status, last('command').entry.stdout], ['done', 'a.txt']);
ps('p3', 'exit 3');
await s.failHook({ ...base, hook_event_name: 'PostToolUseFailure', tool_name: 'PowerShell', tool_use_id: 'p3', tool_input: { command: 'exit 3' }, error: 'Exit code 3' });
assert.deepEqual([last('command').entry.status, last('command').entry.exitCode], ['failed', 3]);
const ac = new AbortController();
const p = s.canUseTool('Bash', { command: 'rm x' }, { signal: ac.signal, toolUseID: 'b4', title: 'Run rm x?' });
const req = last('permission_request').request;
assert.equal(req.title, 'Run rm x?');
await s.respondPermission(req.id, 'deny');
assert.deepEqual(await p, { behavior: 'deny', message: 'Denied by user in Archangel' });
assert.equal(last('permission_resolved').id, req.id); assert.equal(last('command').entry.status, 'denied');
const ac2 = new AbortController();
const p2 = s.canUseTool('Write', { file_path: 'a' }, { signal: ac2.signal, toolUseID: 'w0' });
ac2.abort();
assert.equal((await p2).behavior, 'deny');
const p3 = s.canUseTool('Write', { file_path: 'a' }, { signal: new AbortController().signal, toolUseID: 'w1' });
await s.respondPermission(last('permission_request').request.id, 'allow');
assert.deepEqual(await p3, { behavior: 'allow', updatedInput: { file_path: 'a' } });

// file tracking: modify an existing file, create a new one
const f = join(dir, 'a.txt'); writeFileSync(f, 'one\ntwo\n');
const edit = { ...base, tool_name: 'Edit', tool_use_id: 'e1', tool_input: { file_path: 'a.txt' } };
await s.preHook({ ...edit, hook_event_name: 'PreToolUse' });
writeFileSync(f, 'one\nTWO\nthree\n');
await s.postHook({ ...edit, hook_event_name: 'PostToolUse', tool_response: {} });
let fc = last('file_changed').file;
assert.deepEqual([fc.relPath, fc.kind, fc.additions, fc.deletions], ['a.txt', 'modified', 2, 1]);
const g = join(dir, 'b.txt');
const wr = { ...base, tool_name: 'Write', tool_use_id: 'w2', tool_input: { file_path: g } };
await s.preHook({ ...wr, hook_event_name: 'PreToolUse' });
writeFileSync(g, 'new\n');
await s.postHook({ ...wr, hook_event_name: 'PostToolUse', tool_response: {} });
fc = last('file_changed').file;
assert.deepEqual([fc.relPath, fc.kind, fc.additions], ['b.txt', 'created', 1]);
const d = await s.getFileDiff(f.toUpperCase());
assert.equal(d.before, 'one\ntwo\n'); assert.match(d.unified, /-two\n\+TWO\n\+three/);
assert.equal(await s.getFileDiff(join(dir, 'other.txt')), null, 'untracked path rejected');

s.refreshUsage = async () => {}; // keep the check offline
// result + rate limit event
s.handle({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', rateLimitType: 'five_hour', utilization: 0.5, resetsAt: 1800000000 } });
assert.equal(last('usage').usage.fiveHour.utilization, 50);
s.handle({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0.01, duration_ms: 10 });
assert.deepEqual(last('result'), { type: 'result', ok: true, text: 'done', costUsd: 0.01, durationMs: 10 });

await s.newSession();
assert.equal(await s.getFileDiff(f), null, 'cleared');
rmSync(dir, { recursive: true, force: true });
console.log('session selfcheck OK');
