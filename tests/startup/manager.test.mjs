import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HotelOSManager, WindowsHost } from '../../scripts/windows/manager.mjs';

function fixture() {
  const actions = []; const lines = []; let docker = true;
  const states = { api: { state: 'missing', managed: false }, web: { state: 'missing', managed: false }, bot: { state: 'missing', managed: false } };
  const host = {
    prerequisites: async () => actions.push('prerequisites'),
    dockerReady: async () => docker,
    startDocker: async () => { actions.push('desktop-start'); docker = true; },
    composeUp: async () => actions.push('compose-up'),
    container: async () => ({ state: 'healthy', owned: true }),
    service: async role => states[role],
    launch: async role => { actions.push(`launch-${role}`); states[role] = { state: 'ready', managed: true }; },
    stop: async role => { actions.push(`stop-${role}`); states[role] = { state: 'missing', managed: false }; },
    composeStop: async () => actions.push('compose-stop'),
    openBrowser: () => actions.push('browser'),
  };
  const manager = new HotelOSManager(host, { write: text => lines.push(text) }, { dockerTimeout: 30, containerTimeout: 30, serviceTimeout: 30, interval: 1 });
  return { host, states, actions, lines, manager, docker: value => { docker = value; } };
}
test('Docker-stopped orchestration launches Desktop then probes before Compose', async () => {
  const f = fixture(); f.docker(false); let probes = 0;
  f.host.startDocker = async () => f.actions.push('desktop-start');
  f.host.dockerReady = async () => ++probes >= 3;
  assert.equal(await f.manager.start(true), 0); assert.ok(probes >= 3);
  assert.ok(f.actions.indexOf('desktop-start') < f.actions.indexOf('compose-up'));
  assert.deepEqual(f.actions.filter(a => a.startsWith('launch-')), ['launch-api', 'launch-web', 'launch-bot']);
});
test('running Docker is reused without launching Desktop', async () => { const f = fixture(); await f.manager.start(true); assert.ok(!f.actions.includes('desktop-start')); });
test('all healthy existing services reused and repeated starts create no processes', async () => {
  const f = fixture(); for (const role of Object.keys(f.states)) f.states[role] = { state: 'ready', managed: true };
  await f.manager.start(true); await f.manager.start(true); assert.equal(f.actions.filter(a => a.startsWith('launch-')).length, 0);
});
test('database and Redis health are required before starting API', async () => {
  const f = fixture(); f.host.container = async name => ({ state: name === 'redis' ? 'starting' : 'healthy', owned: true });
  await assert.rejects(() => f.manager.start(true), /PostgreSQL and Redis health.*timeout/); assert.equal(f.actions.filter(a => a.startsWith('launch-')).length, 0);
});
test('ownership failure aborts without launching applications', async () => { const f = fixture(); f.host.container = async () => ({ state: 'healthy', owned: false }); await assert.rejects(() => f.manager.start(true), /ownership/); assert.ok(!f.actions.includes('launch-api')); });
test('Docker timeout does not report success or start Compose', async () => { const f = fixture(); f.host.dockerReady = async () => false; f.host.startDocker = async () => {}; await assert.rejects(() => f.manager.start(true), /Docker Engine.*timeout/); assert.ok(!f.actions.includes('compose-up')); });
test('unhealthy API is not duplicated and frontend remains stopped', async () => {
  const f = fixture(); f.states.api = { state: 'starting', managed: false };
  await assert.rejects(() => f.manager.start(true), /api readiness.*timeout/); assert.ok(!f.actions.includes('launch-api')); assert.ok(!f.actions.includes('launch-web'));
});
test('unrelated API port conflict never starts or stops a process', async () => { const f = fixture(); f.states.api = { state: 'conflict', detail: 'Port 3001 unrelated' }; await assert.rejects(() => f.manager.start(true), /unrelated/); assert.ok(!f.actions.some(a => /launch-|stop-/.test(a))); });
test('unrelated web port conflict does not start Telegram or open browser', async () => { const f = fixture(); f.states.web = { state: 'conflict', detail: 'Port 3000 unrelated' }; await assert.rejects(() => f.manager.start(true), /unrelated/); assert.ok(!f.actions.includes('launch-bot')); assert.ok(!f.actions.includes('browser')); });
test('web readiness timeout never opens browser or claims all ready', async () => {
  const f = fixture(); f.host.launch = async role => { f.states[role] = { state: role === 'web' ? 'starting' : 'ready', managed: true }; };
  await assert.rejects(() => f.manager.start(false), /web readiness.*timeout/); assert.ok(!f.actions.includes('browser')); assert.ok(!f.lines.some(line => line.includes('API and web ready')));
});
test('missing Telegram configuration explicitly disables bot and worker', async () => { const f = fixture(); assert.equal(await f.manager.start(false), 0); assert.ok(!f.actions.includes('launch-bot')); assert.ok(f.lines.some(line => line.includes('DISABLED'))); });
test('old manual bot blocks duplicate polling and is never called connected', async () => {
  const f = fixture(); f.states.bot = { state: 'external', managed: false, detail: 'existing manual bot' };
  assert.equal(await f.manager.start(true), 3); assert.ok(!f.actions.includes('launch-bot')); assert.ok(f.lines.some(line => line.includes('UNVERIFIED'))); assert.ok(!f.lines.some(line => line.includes('polling and worker are ready')));
});
test('Telegram readiness failure prevents an all-ready result', async () => { const f = fixture(); f.states.bot = { state: 'starting', managed: true }; await assert.rejects(() => f.manager.start(true), /bot readiness.*timeout/); assert.ok(!f.actions.includes('launch-bot')); assert.ok(!f.actions.includes('browser')); });
test('graceful shutdown stops bot/worker then web then API before containers', async () => {
  const f = fixture(); await f.manager.start(true); f.actions.length = 0; assert.equal(await f.manager.stop(), 0); assert.deepEqual(f.actions, ['stop-bot', 'stop-web', 'stop-api', 'compose-stop']);
  assert.ok(f.lines.some(line => line.includes('records, volumes and Docker Desktop preserved')));
});
test('manual bot prevents infrastructure shutdown; no force kill is attempted', async () => { const f = fixture(); f.states.bot = { state: 'external', managed: false }; assert.equal(await f.manager.stop(), 1); assert.ok(!f.actions.includes('compose-stop')); assert.ok(!f.actions.includes('stop-bot')); });
test('shutdown failure leaves containers available and returns failure', async () => { const f = fixture(); await f.manager.start(true); f.host.stop = async () => { throw new Error('not acknowledged'); }; assert.equal(await f.manager.stop(), 1); assert.ok(!f.actions.includes('compose-stop')); });
test('restart uses service stop/start and starts exactly one new instance per role', async () => {
  const f = fixture();
  await f.manager.start(true); await f.manager.stop(); await f.manager.start(true);
  assert.equal(f.actions.filter(a => a === 'compose-up').length, 2); assert.equal(f.actions.filter(a => a === 'compose-stop').length, 1); assert.ok(!f.actions.some(a => /seed|migrat|delete|down|volume/.test(a)));
  for (const role of ['api', 'web', 'bot']) assert.equal(f.actions.filter(a => a === `launch-${role}`).length, 2);
});
test('STATUS is read-only and reports unknown bot/worker state', async () => { const f = fixture(); f.states.bot = { state: 'external', managed: false }; assert.equal(await f.manager.status(true), 1); assert.deepEqual(f.actions, []); assert.ok(f.lines.some(line => line.includes('UNVERIFIED'))); });
test('production adapter emits only explicit no-recreate up and volume-preserving service stop', async () => {
  const commands = []; const host = new WindowsHost({ env: {} }, { write() {} }); host.localDocker = async () => {}; host.container = async () => ({ state: 'healthy', owned: true }); host.compose = async args => commands.push(args);
  await host.composeUp(); await host.composeStop();
  assert.deepEqual(commands, [['up', '-d', '--no-deps', '--no-recreate', 'postgres', 'redis'], ['stop', '--timeout', '30', 'postgres', 'redis']]);
});
test('production adapter refuses to start or stop containers with unverified ownership', async () => {
  const host = new WindowsHost({ env: {} }, { write() {} }); host.localDocker = async () => {}; let invoked = false; host.compose = async () => { invoked = true; }; host.container = async () => ({ state: 'healthy', owned: false });
  await assert.rejects(() => host.composeUp(), /conflicts/); await assert.rejects(() => host.composeStop(), /ownership/); assert.equal(invoked, false);
});
test('remote Docker contexts cannot be started or stopped', async () => { const host = new WindowsHost({ env: { DOCKER_HOST: 'ssh://another-computer' } }, { write() {} }); await assert.rejects(() => host.composeUp(), /not local/); await assert.rejects(() => host.composeStop(), /not local/); });
test('an application which exits early fails promptly without duplicate launch', async () => { const f = fixture(); f.host.launch = async role => { f.actions.push(`launch-${role}`); }; await assert.rejects(() => f.manager.start(true), /api exited before readiness/); assert.equal(f.actions.filter(action => action === 'launch-api').length, 1); });
test('final recheck rejects API which fails after initial readiness and does not open browser', async () => { const f = fixture(); let calls = 0; f.host.service = async role => role === 'api' && ++calls > 2 ? { state: 'missing', managed: false } : f.states[role]; await assert.rejects(() => f.manager.start(true), /health changed before startup finished/); assert.ok(!f.actions.includes('browser')); });
test('final recheck rejects bot which fails while frontend is starting', async () => { const f = fixture(); let calls = 0; f.host.service = async role => role === 'bot' && ++calls > 2 ? { state: 'missing', managed: false } : f.states[role]; await assert.rejects(() => f.manager.start(true), /Bot\/worker health changed/); assert.ok(!f.actions.includes('browser')); });
test('private remote readiness failure returns a partial result', async () => {
  const f = fixture(); f.host.remoteStatus = async () => ({ ready: false, detail: 'Private HTTPS unavailable' });
  assert.equal(await f.manager.start(true), 3); assert.equal(await f.manager.status(true), 1);
});
test('managed development server is stopped before production replacement', async () => {
  const f = fixture(); f.states.web = { state: 'ready', managed: true, runtime: { mode: 'development' } };
  await f.manager.start(false); assert.ok(f.actions.indexOf('stop-web') < f.actions.indexOf('launch-web'));
});
test('even a verified HotelOS wildcard listener is rejected', async () => {
  const host = new WindowsHost({ env: {} }, { write() {} });
  host.inventory = async () => ({ ports: [{ port: 3000, pid: 123, address: '0.0.0.0' }], processes: [{ pid: 123, role: 'web', verifiedRoot: true }] });
  const status = await host.service('web'); assert.equal(status.state, 'conflict');
});
