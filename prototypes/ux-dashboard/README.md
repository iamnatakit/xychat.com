# XYCHAT.COM – private UX lab
Standalone buildless prototype; contains exclusively synthetic fixtures. No actual production integration or network calls. State persists locally in the user's browser. Reset restores fixtures.
## Migration to Next.js / NestJS / TypeScript
- UI pages: Overview, Inbox, Queue, Agents, Customers. Move markup into React components; styles are responsive and use tokens.
- data.js: migrate fixture shapes to TypeScript DTOs (Conversation, Message, Agent, LeadStage); mockReply is a deterministic mock, not a real LLM.
- app.js: replace local state and commands with API client for NestJS controllers; enforce authentication, tenant scope, authorization, idempotency and audit trails on the server.
- Suggested operations: GET /conversations?status&channel&q, PATCH /conversations/:id/assignee, PATCH /conversations/:id/stage, POST /conversations/:id/handoff, POST /conversations/:id/messages, POST /conversations/:id/ai-preview.
- Prototype operations do NOT send external messages.
