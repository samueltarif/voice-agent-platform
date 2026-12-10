/** E2-V2 — cliente do controle LOCAL do laboratório (127.0.0.1:8791). */

export function createLabClient(controlUrl, fetchImpl = fetch) {
  const base = new URL(controlUrl);
  if (!['127.0.0.1', 'localhost'].includes(base.hostname)) {
    throw new Error('o controle do laboratório deve ser local');
  }
  async function call(method, path, body) {
    const response = await fetchImpl(new URL(path, base), {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await response.json().catch(() => null);
    if (!response.ok) throw new Error(`laboratório ${method} ${path}: HTTP ${response.status}`);
    return json;
  }
  return {
    health: () => call('GET', '/health'),
    register: (body) => call('POST', '/attempts', body),
    patch: (id, body) => call('PATCH', `/attempts/${id}`, body),
    revoke: (id) => call('POST', `/attempts/${id}/revoke`),
    get: (id) => call('GET', `/attempts/${id}`),
  };
}
