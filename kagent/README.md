# kagent for Headlamp

Standalone Headlamp plugin for [kagent](https://kagent.dev/) 1.0.3. It lists and inspects `api.kagent.dev/v1alpha3` and `ate.dev/v1` resources, streams A2A chat, and browses runtime state through the `subresources.kagent.dev/v1alpha3` aggregated API on Headlamp’s cluster proxy.

This directory is independent of the other plugins in the repository. It targets Headlamp **v0.46** and `@kinvolk/headlamp-plugin` 0.14.0.

## Features

- Sidebar section **kagent** with overview, a dedicated **Chat** page, plus list and detail pages for:
  - `Agent`, `AgentTemplate`, `Harness`, `ModelConfig`, `EgressPolicy`, `RemoteMCPServer` (`api.kagent.dev/v1alpha3`)
  - `WorkerPool`, `SandboxConfig` (`ate.dev/v1`)
- Spec summaries, status conditions, and Headlamp’s standard YAML view/edit/delete actions when RBAC allows. Detail pages use Headlamp’s details layout; managed fields stay in the YAML editor, not on the overview.
- Harness detail shows `spec.kagent.memory` when long-term memory is configured.
- Namespace listing respects Headlamp’s active namespace filter and queries whatever namespaces the signed-in user can access. Cluster-wide namespace `list` is not assumed.
- Create/edit/delete controls for every CRD are gated only with `SelfSubjectAccessReview` (`authorization.k8s.io/v1`) in the target namespace. No resource kind is hardcoded as read-only.
- Agent chat over A2A through Headlamp’s cluster proxy:
  - `GET /clusters/{cluster}/apis/subresources.kagent.dev/v1alpha3/namespaces/{ns}/agents/{name}/card`
  - `POST /clusters/{cluster}/apis/subresources.kagent.dev/v1alpha3/namespaces/{ns}/agents/{name}/chat` with `SendStreamingMessage`
  - The Chat tab lists the Agent's sessions in a left sidebar, newest first, and opens a session with its history when selected. Reopening a session loads its transcript with A2A `ListTasks` on the same `/chat` JSON-RPC endpoint (`includeArtifacts: true`), matching kagent 1.0.3. The active session id is kept in `localStorage` so Chat can restore it after leaving the tab, reloading, or restarting Headlamp.
  - The dedicated **Chat** page (`/kagent/chat`) lets the user pick an Agent they can access, remembers the last chosen Agent, and lists that Agent's sessions. Selecting a session opens its history. **New session** starts a fresh conversation. **Use in chat** and **Open Chat page** on the Agent Chat tab open this page.
  - kagent 1.0.3 `Session.name` is shown when set. Unnamed sessions use a preview of the first user message, then a short session id. Users with write permission can name or rename a session with `SessionService.UpdateSessionName` (`{ sessionId, name }`).
  - `fetch()` + `ReadableStream` SSE parsing so `Authorization: Bearer` can be sent
  - Cancel in-flight streams with `AbortController`
  - Chat uses assistant-ui primitives for the thread, streaming composer, Markdown, and tool calls, driven by the existing A2A client. The layout follows assistant-ui's default Thread: a centered column, user bubbles, unboxed agent replies, and a rounded composer.
- Runtime tabs using Connect JSON on the same agent path:
  - `POST .../sessions?method=<MethodName>` → `kagent.api.v1.SessionService` (`ListSessions`, `UpdateSessionName`)
  - Agent **Tasks** lists conversation tasks with A2A `ListTasks` on `/chat`. `kagent.runtime.v1.TaskStoreService` is actor-only in kagent 1.0.3 and is rejected by `subresources.kagent.dev/v1alpha3` v0.1.0.
  - `POST .../memories?method=<MethodName>` → `kagent.runtime.v1.MemoryService`
  - `POST .../scheduledruns?method=<MethodName>` → `kagent.api.v1.ScheduledRunService`
  - `POST .../sandboxes?method=<MethodName>` → `kagent.runtime.v1.SandboxService`
  - `POST .../checkpoints?method=<MethodName>` → `kagent.api.v1.CheckpointService`
- Runtime tables show readable states, shortened IDs with copy, and decoded creator identities when the value is encoded. Unavailable, 401, 403, and 404 runtime responses render inline instead of failing the page. If the `subresources.kagent.dev/v1alpha3` APIService is missing, Agent pages show an inline notice.

## Memory and sandboxes

kagent **1.0.3 does not ship a Memory CRD**. The 0.x `Memory` resource was replaced by `Harness.spec.kagent.memory`. This plugin never queries a `memories` CRD. Stored memories are listed on the Agent **Memory** runtime tab through `MemoryService`.

Substrate 1.0.0 exposes only `WorkerPool` and `SandboxConfig` under `ate.dev/v1`. This plugin never queries a `sandboxes` CRD. Active sandboxes are listed on the Agent **Sandboxes** runtime tab through `SandboxService`.

## Runtime transport

The default mode is **Settings → Plugins → kagent → `subresources.kagent.dev/v1alpha3` (Headlamp cluster proxy)**. Requests stay on the Headlamp origin and use the active cluster name and Headlamp base URL.

All runtime subresource calls send `Content-Type: application/json`. The aggregated API server transcodes Connect JSON to kagent 1.0.3 gRPC-Web protobuf upstream.

The plugin never sends `user_id` or `userId` in JSON bodies or query strings. Agent namespace and name come from the URL path.

Clusters without the aggregated API server can switch to a same-origin reverse proxy base path such as `/kagent-api`. Cross-origin URLs are rejected.

A reverse proxy on the Headlamp host should forward:

| Browser path | Upstream |
| --- | --- |
| `/kagent-api/agents/{namespace}/{name}/.well-known/agent-card.json` | kagent A2A card |
| `/kagent-api/agents/{namespace}/{name}` | kagent A2A JSON-RPC / SSE |
| `/kagent-api/api/{service}/{method}` | Connect / gRPC-Web JSON |

The proxy must disable response buffering for SSE.

### Bearer token

Headlamp v0.46 stores the active cluster credential in an **HttpOnly cookie**. Plugin JavaScript cannot read that cookie. This plugin:

1. Calls `Utils.auth.getToken(cluster)` when Headlamp exposes a token to plugins.
2. Falls back to a token still present in browser storage from an older session or a custom auth provider.
3. Sends `Authorization: Bearer <token>` on every runtime request when a token is readable.
4. Always uses `credentials: 'include'` so Headlamp cookies and kubeconfig/OIDC sessions work with the cluster proxy.

## RBAC

Kubernetes API access uses the signed-in user’s Headlamp credentials.

| Action | Requirement |
| --- | --- |
| List/detail CRDs | `get`/`list` on the resource |
| Create/edit/delete any listed CRD | matching verb on that resource in the target namespace |
| Chat with an Agent | `update` on `agents.api.kagent.dev` and, in subresources mode, `create` on `agents/chat` in `subresources.kagent.dev` |
| Rename a session | `update` on `agents.api.kagent.dev` and, in subresources mode, `create` on `agents/sessions` in `subresources.kagent.dev` |
| Inspect Agent + card without chat | `get` on the Agent |

Users without chat permission see a notice on the Chat tab and the dedicated Chat page, and keep read-only inspection. Users without write permission cannot rename sessions.

## Build

```sh
cd kagent
npm ci
npm run tsc
npm run lint
npm test
npm run build
```

Node 22 or later.

## Local kind demo

```sh
node scripts/setup-kind.mjs
```

This creates a kind cluster, installs the kagent 1.0.3 CRDs, and registers an in-cluster mock `APIService` for `subresources.kagent.dev/v1alpha3`. Requests from Headlamp flow through kube-apiserver to that mock.

Install **only** this plugin into Headlamp’s plugin directory. Sample manifests live in `dev/samples.yaml`. CRDs are in `dev/crds/`. Tenant RBAC examples are in `dev/rbac.yaml`: `tenant-owner` can write Agents, Harnesses, and WorkerPools in `team-a` and create `agents/chat`; `tenant-viewer` is read-only and cannot create `agents/chat`.

Optional same-origin reverse-proxy fallback:

```sh
node scripts/mock-kagent-api.mjs
node scripts/same-origin-proxy.mjs
```

## Demo

The `demo/` directory contains screenshots and a full walkthrough recorded against stock Headlamp v0.46, a kind cluster with the kagent 1.0.3 CRDs, and the `subresources.kagent.dev/v1alpha3` APIService. List and detail pages follow Headlamp’s built-in resource views. YAML is opened from the standard view/edit action. `kagent_headlamp_kind_walkthrough.mp4` covers overview, Agent tabs, YAML, chat, session resume, the dedicated Chat page, runtime tabs, and tenant RBAC. `kagent_chat_page_walkthrough.mp4` shows the dedicated Chat page, session names, and Agent Chat tab handoff.
