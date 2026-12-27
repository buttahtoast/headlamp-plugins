# kagent for Headlamp

Standalone Headlamp plugin for [kagent](https://kagent.dev/) 1.0.3. It lists and inspects `api.kagent.dev/v1alpha3` and `ate.dev/v1` resources, streams A2A chat, and browses runtime state through a same-origin `/kagent-api` proxy.

This directory is independent of the other plugins in the repository. It targets Headlamp **v0.46** and `@kinvolk/headlamp-plugin` 0.14.0.

## Features

- Sidebar section **kagent** with overview plus list and detail pages for:
  - `Agent`, `AgentTemplate`, `Harness`, `ModelConfig`, `EgressPolicy`, `RemoteMCPServer` (`api.kagent.dev/v1alpha3`)
  - `WorkerPool`, `SandboxConfig` (`ate.dev/v1`)
- Spec summaries, status conditions, YAML view, and YAML create/edit/delete when RBAC allows.
- Harness detail shows `spec.kagent.memory` when long-term memory is configured.
- Namespace listing respects Headlamp’s active namespace filter and queries whatever namespaces the signed-in user can access. Cluster-wide namespace `list` is not assumed.
- Create/edit/delete controls for every CRD are gated only with `SelfSubjectAccessReview` (`authorization.k8s.io/v1`) in the target namespace. No resource kind is hardcoded as read-only.
- Agent chat over A2A:
  - `GET {proxy}/agents/{namespace}/{name}/.well-known/agent-card.json`
  - `POST {proxy}/agents/{namespace}/{name}` with `SendStreamingMessage`
  - `fetch()` + `ReadableStream` SSE parsing so `Authorization: Bearer` can be sent
  - Cancel in-flight streams with `AbortController`
- Runtime tabs using Connect-Web JSON under `{proxy}/api/`:
  - `SessionService`, `TaskStoreService`, `MemoryService`, `ScheduledRunService`, `SandboxService`, `CheckpointService`
- Unavailable, 401, 403, and 404 runtime responses render inline instead of failing the page.

## Memory and sandboxes

kagent **1.0.3 does not ship a Memory CRD**. The 0.x `Memory` resource was replaced by `Harness.spec.kagent.memory`. This plugin never queries a `memories` CRD. Stored memories are listed on the Agent **Memory** runtime tab through `MemoryService` at `/kagent-api/api/`.

Substrate 1.0.0 exposes only `WorkerPool` and `SandboxConfig` under `ate.dev/v1`. This plugin never queries a `sandboxes` CRD. Active sandboxes are listed on the Agent **Sandboxes** runtime tab through `SandboxService` at `/kagent-api/api/`.

## Same-origin `/kagent-api` proxy

The plugin never calls a cross-origin kagent URL. Configure the base path under **Settings → Plugins → kagent**. The default is `/kagent-api`.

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
3. Sends `Authorization: Bearer <token>` on every `/kagent-api` request when a token is readable.
4. Always uses `credentials: 'include'` so same-origin Headlamp cookies are forwarded when the proxy is in cookie scope.

The reverse proxy should authenticate the Headlamp user (Bearer token and/or Headlamp session cookie) before forwarding to kagent.

## RBAC

Kubernetes API access uses the signed-in user’s Headlamp credentials.

| Action | Requirement |
| --- | --- |
| List/detail CRDs | `get`/`list` on the resource |
| Create/edit/delete any listed CRD | matching verb on that resource in the target namespace |
| Chat with an Agent | `update` on `agents.api.kagent.dev` in that namespace (and name) |
| Inspect Agent + card without chat | `get` on the Agent |

Users without `update` see a permission notice on the Chat tab and keep read-only inspection.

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
# mock A2A + Connect API
node scripts/mock-kagent-api.mjs
# stock Headlamp, then same-origin proxy
node scripts/same-origin-proxy.mjs
```

Install **only** this plugin into Headlamp’s plugin directory. Open `http://127.0.0.1:8080`. The mock API requires `Authorization: Bearer …`. For a kubeconfig-backed Headlamp session that does not expose a JS token, sign in with a service-account token or place a token where `getToken` / storage fallback can read it.

Sample manifests live in `dev/samples.yaml`. CRDs are in `dev/crds/`. Tenant RBAC examples are in `dev/rbac.yaml`: `tenant-owner` can write Agents, Harnesses, and WorkerPools in `team-a`; `tenant-viewer` is read-only.

## Demo

The `demo/` directory contains screenshots and a full walkthrough recorded against stock Headlamp v0.46, a kind cluster with the kagent 1.0.3 CRDs, and a same-origin mock `/kagent-api` proxy.
