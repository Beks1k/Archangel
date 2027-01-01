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

console.log('selfcheck OK');
