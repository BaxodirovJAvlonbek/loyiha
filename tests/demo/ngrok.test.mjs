import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request, createServer } from 'node:http';
import { join } from 'node:path';
import { exactNgrokOrigin, exactDemoOrigin, exactTunnelOrigin, isolatedEnvironment } from '../../scripts/demo/safety.mjs';
import { validateNgrokConfiguration, ngrokPolicy, ngrokAgentConfiguration, isNgrokChallenge, prepareNgrok } from '../../scripts/demo/ngrok.mjs';
import { createDemoGateway } from '../../scripts/demo/gateway.mjs';
import { projectRoot } from '../../scripts/windows/runtime-control.mjs';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const config = () => ({ version: 1, origin: 'https://synthetic-fixture.ngrok-free.app', executable: join(projectRoot, '.hotelos-demo/tools/ngrok.exe'), authtoken: 'synthetic_never_live_token_123456', username: 'demo_gate', password: 'Gate-' + 'x'.repeat(32), originSecret: 'b'.repeat(64) });

test('ngrok accepts only an exact HTTPS free dev origin; Cloudflare validation stays strict', () => {
  for (const domain of ['ngrok-free.app', 'ngrok-free.dev']) assert.equal(exactNgrokOrigin(`https://synthetic.${domain}`), `https://synthetic.${domain}`);
  for (const origin of ['http://synthetic.ngrok-free.app', 'https://synthetic.ngrok-free.app/', 'https://synthetic.ngrok-free.app/path', 'https://synthetic.ngrok-free.app?x=1', 'https://synthetic.ngrok-free.app:444', 'https://synthetic.ngrok-free.app.attacker.invalid', 'https://a.b.ngrok-free.app', 'https://u:p@synthetic.ngrok-free.app', 'https://*.ngrok-free.app', 'https://paid.ngrok.app']) assert.throws(() => exactNgrokOrigin(origin));
  assert.throws(() => exactTunnelOrigin(config().origin)); assert.throws(() => exactDemoOrigin(config().origin)); assert.equal(exactDemoOrigin(config().origin, 'ngrok'), config().origin);
  assert.throws(() => exactDemoOrigin(config().origin, 'unknown'));
});

test('mandatory Basic Auth precedes origin proof; only documented free policy actions are used', () => {
  const value = config(); const actions = ngrokPolicy(value).on_http_request[0].actions;
  assert.deepEqual(actions.map(action => action.type), ['basic-auth', 'add-headers']);
  assert.equal(actions[0].config.enforce, true); assert.equal(actions[0].config.realm, 'HotelOS-DEMO');
  assert.deepEqual(actions[0].config.credentials, [`${value.username}:${value.password}`]);
  assert.equal(actions[1].config.headers['x-hotelos-demo-edge-key'], value.originSecret);
  for (const field of ['authtoken', 'password', 'originSecret']) assert.throws(() => validateNgrokConfiguration({ ...value, [field]: 'short' }));
});

test('ngrok agent inspection, remote management and default config are disabled', () => {
  const value = ngrokAgentConfiguration(config()); assert.equal(value.agent.web_addr, false); assert.equal(value.agent.remote_management, false); assert.equal(value.agent.log_level, 'warn'); assert.equal(value.agent.update_check, false);
  const env = isolatedEnvironment({ databasePassword: 'fixture', installId: 'fixture', adminPassword: 'fixture', loginPassword: 'fixture', emptyEnvPath: 'fixture', provider: 'ngrok', origin: config().origin }, { TELEGRAM_BOT_TOKEN: 'must-not-leak', NGROK_AUTHTOKEN: 'must-not-inherit', NODE_OPTIONS: '--require evil' });
  assert.ok(env.WEB_ORIGINS.endsWith(config().origin)); assert.equal(env.TELEGRAM_BOT_TOKEN, ''); assert.equal(env.NGROK_AUTHTOKEN, undefined); assert.equal(env.NODE_OPTIONS, undefined);
});

test('private ngrok preparation never puts tokens or gate passwords in process arguments', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'hotelos-ngrok-config-'));
  await assert.rejects(prepareNgrok(directory));
  const value = { ...config(), executable: join(directory, 'ngrok.exe') }; await writeFile(value.executable, 'fixture-only-not-executable');
  await writeFile(join(directory, 'ngrok.json'), JSON.stringify(value)); await assert.rejects(prepareNgrok(directory));
  await writeFile(join(directory, 'DEMO-ACCESS.txt'), `Username: ${value.username}\nPassword: ${value.password}`);
  const prepared = await prepareNgrok(directory);
  for (const secret of [value.authtoken, value.password, value.originSecret]) assert.ok(!prepared.arguments.join(' ').includes(secret));
  assert.ok(prepared.arguments.includes('--inspect=false')); assert.ok(prepared.arguments.includes('--traffic-policy-file')); assert.ok(prepared.arguments.includes('--config'));
  assert.equal(JSON.parse(await readFile(join(directory, 'ngrok-policy.json'), 'utf8')).on_http_request[0].actions[0].config.enforce, true);
});

test('readiness requires a real Basic Auth challenge, not a warning page or open origin', () => {
  assert.equal(isNgrokChallenge(new Response('fixture', { status: 401, headers: { 'www-authenticate': 'Basic realm="HotelOS-DEMO"' } })), true);
  for (const response of [new Response('warning'), new Response('closed', { status: 503 }), new Response('denied', { status: 403 }), new Response('other', { status: 401, headers: { 'www-authenticate': 'Basic realm="another"' } })]) assert.equal(Boolean(isNgrokChallenge(response)), false);
});

test('local ngrok gateway fixture requires private edge proof and still strips all upstream credentials', async () => {
  let forwarded;
  const api = createServer((req, res) => { forwarded = req.headers; res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"message":"fixture requires HotelOS session"}'); });
  await new Promise(done => api.listen(0, '127.0.0.1', done));
  const reservation = createServer(); await new Promise(done => reservation.listen(0, '127.0.0.1', done)); const port = reservation.address().port; await new Promise(done => reservation.close(done));
  const value = config();
  await assert.rejects(createDemoGateway(projectRoot, { provider: 'ngrok', port }));
  const gateway = await createDemoGateway(projectRoot, { port, provider: 'ngrok', origin: value.origin, originSecret: value.originSecret, api: `http://127.0.0.1:${api.address().port}` });
  const call = (path, headers = {}, method = 'GET') => new Promise((accept, reject) => {
    const child = request({ hostname: '127.0.0.1', port, path, method, headers: { host: new URL(value.origin).host, ...headers } }, response => { const chunks = []; response.on('data', chunk => chunks.push(chunk)); response.on('end', () => accept({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString() })); }); child.on('error', reject); child.end();
  });
  try {
    await gateway.listen(); gateway.open(value.origin);
    assert.equal((await call('/')).status, 403);
    assert.equal((await call('/', { authorization: 'Basic fixture-cannot-bypass-edge-proof' })).status, 403);
    assert.equal((await call('/', { 'x-hotelos-demo-edge-key': 'c'.repeat(64) })).status, 403);
    assert.equal((await call('/', { 'x-hotelos-demo-edge-key': 'é'.repeat(64) })).status, 403);
    const proof = { 'x-hotelos-demo-edge-key': value.originSecret };
    assert.ok((await call('/', proof)).body.includes('data-transport="ngrok"'));
    assert.equal((await call('/', { ...proof, host: 'other.ngrok-free.app' })).status, 403);
    assert.equal((await call('/api/auth/login', { ...proof, origin: 'https://attacker.invalid' }, 'POST')).status, 403);
    const response = await call('/api/auth/me', { ...proof, authorization: 'Basic must-not-forward', cookie: 'hotelos_session=production-must-not-forward; hotelos_demo_session=' + 'a'.repeat(64) });
    assert.equal(response.status, 401); assert.equal(forwarded.authorization, undefined); assert.equal(forwarded['x-hotelos-demo-edge-key'], undefined); assert.equal(forwarded.cookie, 'hotelos_demo_session=' + 'a'.repeat(64));
    for (const path of ['/.hotelos-demo/ngrok.json', '/.hotelos-demo/ngrok-policy.json', '/.hotelos-demo/DEMO-ACCESS.txt', '/api/internal/health']) assert.equal((await call(path, proof)).status, 404);
  } finally { await gateway.close(); await new Promise(done => api.close(done)); }
});
