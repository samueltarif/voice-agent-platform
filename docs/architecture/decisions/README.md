# Architecture Decision Records (ADRs)

Este diretório contém o histórico oficial de decisões arquiteturais do projeto registradas no formato Architecture Decision Record (ADR).

---

## Estrutura Padrão de cada ADR

Cada registro segue rigorosamente a seguinte anatomia:
- **Status**: Estado da decisão (`Proposed`, `Accepted`, `Deprecated`, `Superseded`).
- **Context**: O cenário técnico ou de negócio que exigiu a tomada de decisão.
- **Decision**: A escolha arquitetural confirmada.
- **Alternatives Considered**: Outras abordagens avaliadas e motivos de descarte.
- **Consequences**: Consequências positivas e desvantagens/compromissos assumidos.

---

## Índice de ADRs Aprovados

| ADR | Título | Data | Status |
| :--- | :--- | :--- | :--- |
| [ADR-001](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-001-monorepo.md) | Adoção de Monorepo Modular | 2026-09-21 | Accepted |
| [ADR-002](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-002-modular-architecture.md) | Arquitetura Modular e Vertical Slices | 2026-09-21 | Accepted |
| [ADR-003](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-003-multi-tenant.md) | Multi-Tenancy Nativo com Isolamento Lógico | 2026-09-21 | Accepted |
| [ADR-004](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-004-provider-adapter-pattern.md) | Padrão Provider/Adapter para Serviços Externos | 2026-09-21 | Accepted |
| [ADR-005](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-005-event-driven-boundaries.md) | Fronteiras Orientadas a Eventos Internos Versionáveis | 2026-09-21 | Accepted |
| [ADR-006](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-006-mobile-first.md) | Abordagem de Interface Mobile-First Unificada | 2026-09-21 | Accepted |
| [ADR-007](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-007-frontend-stack.md) | Stack Frontend Web, Design System Compartilhado e Application Shell Mobile-First | 2026-09-22 | Accepted |
| [ADR-008](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-008-persistence-auth-multitenancy.md) | Fundação de Persistência, Autenticação e Multi-Tenancy (Fase 4) | 2026-09-22 | Accepted |
| [ADR-009](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-009-agent-studio-aggregate-versioning-persistence.md) | Agent Studio Aggregate, Versioning and Persistence | 2026-09-23 | Accepted |
| [ADR-010](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-010-api-boundary-asymmetric-internal-service-auth.md) | API Boundary and Asymmetric Internal Service Authentication | 2026-09-23 | Accepted |
| [ADR-011](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-011-commercial-entitlement-resolution-access-eligibility.md) | Commercial Entitlement Resolution and Access Eligibility | 2026-09-23 | Accepted |
| [ADR-012](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-012-concrete-internal-service-assertion-cryptographic-profile.md) | Perfil Criptográfico Concreto da Asserção Interna de Serviço | 2026-09-23 | Accepted |
| [ADR-013](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-013-user-scoped-tenant-bootstrap-auth.md) | User-Scoped Tenant Bootstrap Authentication for Dynamic Organization Discovery | 2026-09-24 | Accepted |
| [ADR-014](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-014-provider-neutral-voice-runtime-foundation.md) | Provider-Neutral Voice Runtime Foundation e Modelo Determinístico de Sessão | 2026-09-28 | Accepted |
| [ADR-015](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-015-twilio-conversation-relay-adapter.md) | Twilio ConversationRelay Adapter Boundary e Protocolo de Transporte | 2026-09-28 | Superseded para o piloto (07/12/2026; DEC-073/076/077) |
| [ADR-016](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-016-twilio-live-call-gateway.md) | Twilio Live Call Gateway and Server-Side Bootstrap Binding | 2026-09-29 | Accepted |
| [ADR-017](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-017-provider-neutral-conversation-model-runtime.md) | Provider-Neutral Conversation Model Runtime and Context Composition | 2026-09-29 | Accepted |
| [ADR-018](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-018-openai-conversation-model-adapter.md) | OpenAI Conversation Model Adapter and Primary Provider Decision | 2026-09-29 | Superseded como provedor de conversa (07/12/2026; DEC-042/076) |
| [ADR-019](file:///D:/voice-agent-platform/docs/architecture/decisions/ADR-019-jev-guarded-runtime-integration.md) | Jev Guarded Runtime Integration Architecture | 2026-09-30 | Accepted |
