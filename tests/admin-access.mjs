import handler from '../api/admin.js';

function responseMock() {
  return {
    statusCode: 200, headers: {}, body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

const original = {
  id: process.env.ADMIN_ID,
  password: process.env.ADMIN_PASSWORD,
  secret: process.env.ADMIN_SESSION_SECRET
};

try {
  process.env.ADMIN_ID = 'test-admin';
  process.env.ADMIN_PASSWORD = 'test-password';
  process.env.ADMIN_SESSION_SECRET = 'test-session-secret-at-least-32-characters';

  const loginResponse = responseMock();
  await handler({
    method: 'POST', body: { action: 'login', id: 'test-admin', password: 'test-password' },
    headers: {}, socket: { remoteAddress: '127.0.0.20' }, url: '/api/admin'
  }, loginResponse);
  if (loginResponse.statusCode !== 200) throw new Error(`Admin login failed: ${loginResponse.statusCode}`);
  const cookie = String(loginResponse.headers['Set-Cookie']).split(';')[0];
  if (!cookie.startsWith('slip_admin_session=')) throw new Error('Signed admin cookie was not issued.');

  const statusResponse = responseMock();
  await handler({ method: 'GET', query: { action: 'status' }, headers: { cookie }, socket: { remoteAddress: '127.0.0.20' }, url: '/api/admin?action=status' }, statusResponse);
  if (statusResponse.statusCode !== 200 || statusResponse.body?.authenticated !== true) throw new Error('Authenticated status check failed.');
  if ('maps' in statusResponse.body) throw new Error('Status check unnecessarily exposed the moderation map list.');

  const anonymousResponse = responseMock();
  await handler({ method: 'GET', query: { action: 'status' }, headers: {}, socket: { remoteAddress: '127.0.0.21' }, url: '/api/admin?action=status' }, anonymousResponse);
  if (anonymousResponse.statusCode !== 401) throw new Error('Anonymous status check was not rejected.');

  console.log(JSON.stringify({ ok: true, signedCookie: true, authenticatedStatus: true, anonymousRejected: true, mapsNotExposed: true }));
} finally {
  if (original.id === undefined) delete process.env.ADMIN_ID; else process.env.ADMIN_ID = original.id;
  if (original.password === undefined) delete process.env.ADMIN_PASSWORD; else process.env.ADMIN_PASSWORD = original.password;
  if (original.secret === undefined) delete process.env.ADMIN_SESSION_SECRET; else process.env.ADMIN_SESSION_SECRET = original.secret;
}
