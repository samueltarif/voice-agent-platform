/**
 * E2-V2 — cliente mínimo da API REST da Millis (OpenAPI oficial
 * `https://api-west.millis.ai/openapi.json`, consultada em 07/12/2026):
 * cabeçalho `authorization` com a CHAVE PRIVADA; `POST /agents`
 * (`name` + `config`), `DELETE /agents/{agent_id}`, `GET /call-logs/{session_id}`
 * e `GET /call-logs?agent_id=…`. Criar agente cria RECURSO no fornecedor ⇒
 * exige o portão armado. Leituras não geram custo esperado (a confirmar, M5).
 */

export function createMillisClient({ privateKey, apiBase, fetchImpl = fetch }) {
  if (typeof privateKey !== 'string' || privateKey.length < 16) {
    throw new Error('MILLIS_PRIVATE_KEY ausente');
  }
  const base = new URL(apiBase);
  if (base.protocol !== 'https:') throw new Error('API da Millis deve ser https://');

  async function call(method, path, body) {
    const response = await fetchImpl(new URL(path, base), {
      method,
      headers: {
        authorization: privateKey,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: response.status, ok: response.ok, json };
  }

  return {
    /** CRIA RECURSO. Devolve `{ status, agentId, validationError }`. */
    async createAgent(armed, body) {
      if (armed?.kind !== 'ARMED') throw new Error('createAgent exige portão armado');
      const result = await call('POST', '/agents', body);
      if (result.ok && typeof result.json?.id === 'string') {
        return { status: result.status, agentId: result.json.id, validationError: null };
      }
      return {
        status: result.status,
        agentId: null,
        validationError: result.status === 422 ? summarizeValidation(result.json) : null,
      };
    },
    async deleteAgent(armed, agentId) {
      if (armed?.kind !== 'ARMED') throw new Error('deleteAgent exige portão armado');
      const result = await call('DELETE', `/agents/${encodeURIComponent(agentId)}`);
      return { status: result.status, success: result.json?.success === true };
    },
    getCallLog: (sessionId) => call('GET', `/call-logs/${encodeURIComponent(sessionId)}`),
    listCallLogsByAgent: (agentId) =>
      call('GET', `/call-logs?agent_id=${encodeURIComponent(agentId)}&limit=5`),
  };
}

/** Só os caminhos dos campos recusados (o corpo de erro pode ecoar valores enviados). */
export function summarizeValidation(json) {
  const detail = Array.isArray(json?.detail) ? json.detail : [];
  return detail.map((item) => (Array.isArray(item?.loc) ? item.loc.join('.') : '?')).slice(0, 20);
}
