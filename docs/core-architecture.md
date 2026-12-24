# MidSky Core Architecture & Integration Report

## 1. Central Application Service Architecture (`app/core/`)

MidSky now coordinates all desktop, AI, security, and integration subsystems through a unified service layer in `app/core/`:

- **`EventBus`** (`app/core/event-bus.js`): Structured, secret-redacting event bus supporting typed and wildcard (`*`) subscriptions, isolated subscriber error handling, and a bounded event history.
- **`ApplicationServiceRegistry` & `ServiceLifecycleManager`** (`app/core/service-registry.js`): Registers services with explicit dependencies, resolves initialization in topological order (detecting cycles), reports per-service `health()`, and shuts down services in reverse dependency order.
- **`PermissionService` & `AuthorizationService`** (`app/core/permission-service.js`): Wraps `PermissionCenter` and `SecuritySession`, enforces input validation (`validateUntrustedInput`), risk classification (`LOW | MEDIUM | HIGH`), and requires `trusted_ui` approval for `HIGH` risk actions (never permitting AI-self-approval).
- **`CentralToolRegistry`** (`app/tool-registry/index.js`) & **`registerDefaultTools`** (`app/core/tool-catalog.js`): Registers tools across all 12 categories (`desktop`, `browser`, `files`, `coding`, `vision`, `voice`, `memory`, `research`, `documents`, `data`, `integrations`, `workflows`) with input/output schemas, permissions, risk levels, timeouts, and independent verification hooks.
- **`ExecutionService`** (`app/core/execution-service.js`): Enforces the 10-stage execution pipeline:
  1. Request
  2. Input validation
  3. Tool discovery
  4. Permission check
  5. Risk classification
  6. User approval (if required)
  7. Execution (with timeout and `AbortSignal`)
  8. Result validation & secret redaction
  9. Independent verification
  10. Audit logging
- **`ActivityAuditService`** (`app/core/audit-service.js`): Subscribes to `EventBus` lifecycle events (`task.*`, `agent.assigned`, `tool.invoked`, `approval.*`, `action.completed`, `verification.failed`, `integration.*`, `permission.changed`) and records redacted entries to `ActivityTimeline`.
- **Domain Services** (`app/core/services.js`): `TaskService`, `MemoryService`, `IntegrationService`, `PluginService`, and `SkillService` wrap existing subsystem stores and registries with uniform `init()`, `health()`, and `shutdown()` lifecycles.
- **`createApplicationCore`** (`app/core/bootstrap.js`): Instantiates and wires the entire service graph, including previously disconnected modules (`data-agent`, `meeting`, `presentation`, `marketplace`, `sync`, `platform`, `perf`).

## 2. Subsystem Integration Matrix

| Subsystem | Exists | Functional | Initialized in Core | Connected to `main.js` | IPC / Preload | Tests | Security Controls |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `tool-registry` | Yes | Yes | Yes | Yes (`serviceBridge`) | Via `featureAction` | `architecture-pillars`, `core-architecture` | Schema + `PermissionCenter` + `ExecutionService` |
| `security` | Yes | Yes | Yes (`PermissionService`) | Yes | `featureAction` (`privacyDashboard`) | `security-architecture`, `core-architecture` | `trusted_ui` approval, secret redaction |
| `agent` & `multi-agent` | Yes | Yes | Yes (`TaskService`) | Yes | `agent-board-preload.js` | `agent`, `multi-agent` | Sender-validated IPC, independent verifier |
| `persistent` | Yes | Yes | Yes (`TaskService`) | Yes | Bar / Workspace | `persistent`, `core-architecture` | Interrupted-task confirmation |
| `memory` | Yes | Yes | Yes (`MemoryService`) | Yes (incl. `memory:update`) | `memory-ui-preload.js` | `memory` | Secret filtering (`containsSecret`) |
| `knowledge` & `desktop-search` | Yes | Yes | Yes | Yes | `featureAction`, `pickFolder` | `knowledge`, `desktop-search` | Approved-folder scoping |
| `coding` | Yes | Yes | Yes | Yes | `coding-ui-preload.js` | `coding`, `debug`, `git` | Approval gate on test execution |
| `browser` & `research` & `monitor` | Yes | Yes | Yes | Yes | Bar / `featureAction` | `browser*`, `research`, `monitor` | Untrusted page isolation |
| `files` & `studio` | Yes | Yes | Yes | Yes | `studio-ui-preload.js` | `files`, `studio` | Path traversal guard, non-destructive save |
| `automation` | Yes | Yes | Yes | Yes | Bar / `featureAction` | `automation-suite`, `workflows` | Replay approval checkpoints |
| `vision` & `voice` & `audio-intel` | Yes | Yes | Yes | Yes | `preload.js` | `vision`, `voice-upgrade`, `audio-intel` | Privacy mode, self-echo & barge-in guards |
| `app-intel` & `shortcut-trainer` | Yes | Yes | Yes | Yes | Bar | `app-intel-and-shortcuts`, `shortcut-trainer` | Collision prevention |
| `plugins` & `skills` | Yes | Yes | Yes (`PluginService`, `SkillService`) | Yes | `featureAction` | `platform-extensions` | Worker process isolation (`plugins/worker.js`) |
| `integrations` & `connectors` | Yes | Yes | Yes (`IntegrationService`) | Yes | `featureAction` | `integrations-platform`, `adapters` | `external_integrations` permission + approval |
| `workspaces` & `productivity` & `presentation` | Yes | Yes | Yes | Yes | `workspace-preload.js` | `workspace-and-timeline`, `agents-and-studios` | Sender-validated Workspace IPC |
| `remote` & `sync` & `notifications` | Yes | Yes | Yes | Yes | `featureAction` | `adapters`, `security-audit-fixes` | Token exchange, AES-GCM sync |
| `data-agent` & `meeting` & `marketplace` & `platform` & `perf` | Yes | Yes | Yes (`bootstrap.js`) | Yes (`serviceBridge`) | Via Core / Tools | `agents-and-studios`, `architecture-pillars`, `core-architecture` | Read-only SQLite, consent-gated recording, Ed25519 signatures |

## 3. Main Process Modularization & IPC Security

- **`app/core/ipc-security.js` (`IpcSecurityGuard`)**: Enforces `authorizeSender`, `validatePayload` (byte limits + prototype/traversal checks), per-channel rate limiting, and `sanitizeError`.
- **`app/main/ipc-bar.js` (`registerBarIpc`)**: Extracts and hardens `settings`, `getKey`, `resize`, `stop`, `quit`, `hide`, `audio`, and `warm` handlers (previously `hide`, `audio`, `warm`, and fallback `stop` lacked strict sender/payload checks).
- **`app/main/service-bridge.js` (`createServiceBridge`)**: Bridges `app/main.js` lifecycle (`app.whenReady()` -> `init()`, `will-quit` -> `shutdown()`) to `app/core/`.
- **`app/main.js`**: Added missing `memory:update` IPC handler matching `app/memory-ui-preload.js`.
