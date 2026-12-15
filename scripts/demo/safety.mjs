export const allowedEmail = 'oromhotel44@gmail.com';
export const demoPort = 8089;
export const apiPort = 3301;
export const databasePort = 55432;
export const metricsPort = 20389;
export const localOrigin = `http://localhost:${demoPort}`;
export function assertDemoDatabaseURL(value) {
  const url = new URL(value);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== '127.0.0.1' || url.port !== String(databasePort)
    || url.username !== 'hotelos_demo' || url.pathname !== '/hotelos_demo' || url.search || url.hash || !url.password) {
    throw new Error('Demo database isolation check failed. Only the dedicated loopback demo database is permitted.');
  }
  return url;
}
export function exactTunnelOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.origin !== value || url.username || url.password || url.port || url.search || url.hash
    || !/^[a-z0-9]+(?:-[a-z0-9]+)*\.trycloudflare\.com$/.test(url.hostname)) throw new Error('Invalid exact Quick Tunnel HTTPS origin.');
  return url.origin;
}
export function exactNgrokOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.origin !== value || url.username || url.password || url.port || url.search || url.hash
    || !/^[a-z0-9]+(?:-[a-z0-9]+)*\.ngrok-free\.(?:app|dev)$/.test(url.hostname)) throw new Error('Use only the exact HTTPS dev domain assigned to your free ngrok account.');
  return url.origin;
}
export function exactDemoOrigin(value, provider = 'cloudflare') {
  if (provider === 'ngrok') return exactNgrokOrigin(value);
  if (provider !== 'cloudflare') throw new Error('Unknown demo transport.');
  return exactTunnelOrigin(value);
}
export function protectedTunnelArguments() {
  return ['tunnel', '--no-autoupdate', '--protocol', 'http2', '--edge-ip-version', '4', '--metrics', `127.0.0.1:${metricsPort}`, '--url', `http://127.0.0.1:${demoPort}`, '--allowed-mail', allowedEmail];
}
export function systemEnvironment(inherited = process.env) {
  const env = {};
  for (const key of ['SystemRoot', 'WINDIR', 'ComSpec', 'PATH', 'Path', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramFiles', 'ProgramFiles(x86)']) if (inherited[key]) env[key] = inherited[key];
  return env;
}
export function isolatedEnvironment(config, inherited = process.env) {
  const env = systemEnvironment(inherited);
  const database = `postgresql://hotelos_demo:${encodeURIComponent(config.databasePassword)}@127.0.0.1:${databasePort}/hotelos_demo`;
  assertDemoDatabaseURL(database);
  return { ...env, DATABASE_URL: database, HOTELOS_DEMO: '1', HOTELOS_LOCAL_CONTROL: '1', API_HOST: '127.0.0.1', API_PORT: String(apiPort), NODE_ENV: 'production',
    WEB_ORIGINS: [localOrigin, `http://127.0.0.1:${demoPort}`, ...(config.origin ? [exactDemoOrigin(config.origin, config.provider)] : [])].join(','),
    TELEGRAM_BOT_TOKEN: '', INTERNAL_WORKER_SECRET: '', BOT_MODE: 'disabled', REDIS_URL: '', NEXT_TELEMETRY_DISABLED: '1',
    DEMO_INSTALL_ID: config.installId, DEMO_ADMIN_PASSWORD: config.adminPassword, DEMO_LOGIN_PASSWORD: config.loginPassword,
    DOTENV_CONFIG_PATH: config.emptyEnvPath,
  };
}
