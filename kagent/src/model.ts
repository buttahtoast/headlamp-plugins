export const KAGENT_GROUP = 'api.kagent.dev';
export const KAGENT_VERSION = 'v1alpha3';
export const KAGENT_API = `${KAGENT_GROUP}/${KAGENT_VERSION}`;
export const ATE_GROUP = 'ate.dev';
export const ATE_VERSION = 'v1';
export const ATE_API = `${ATE_GROUP}/${ATE_VERSION}`;
export const SUBRESOURCES_GROUP = 'subresources.kagent.dev';
export const SUBRESOURCES_VERSION = 'v1alpha3';
export const SUBRESOURCES_API = `${SUBRESOURCES_GROUP}/${SUBRESOURCES_VERSION}`;
export const DEFAULT_PROXY_BASE = '/kagent-api';
export const DEFAULT_RUNTIME_MODE = 'subresources' as const;
export const PLUGIN_NAME = 'kagent';

export type RuntimeMode = 'subresources' | 'proxy';

export interface Condition {
  type: string;
  status: string;
  reason?: string;
  message?: string;
  lastTransitionTime?: string;
  observedGeneration?: number;
}

export interface Manifest {
  apiVersion: string;
  kind: string;
  metadata: {
    name: string;
    namespace?: string;
    uid?: string;
    resourceVersion?: string;
    generation?: number;
    creationTimestamp?: string;
    labels?: Record<string, string>;
    annotations?: Record<string, string>;
    [key: string]: unknown;
  };
  spec?: Record<string, any>;
  status?: Record<string, any> & { conditions?: Condition[] };
}

export type ResourceId =
  | 'agents'
  | 'agenttemplates'
  | 'harnesses'
  | 'modelconfigs'
  | 'egresspolicies'
  | 'remotemcpservers'
  | 'workerpools'
  | 'sandboxconfigs';

export interface ResourceDescriptor {
  id: ResourceId;
  kind: string;
  plural: string;
  group: string;
  version: string;
  namespaced: boolean;
  label: string;
  icon: string;
}

export const resources: Record<ResourceId, ResourceDescriptor> = {
  agents: {
    id: 'agents',
    kind: 'Agent',
    plural: 'agents',
    group: KAGENT_GROUP,
    version: KAGENT_VERSION,
    namespaced: true,
    label: 'Agents',
    icon: 'mdi:robot-outline',
  },
  agenttemplates: {
    id: 'agenttemplates',
    kind: 'AgentTemplate',
    plural: 'agenttemplates',
    group: KAGENT_GROUP,
    version: KAGENT_VERSION,
    namespaced: true,
    label: 'Agent templates',
    icon: 'mdi:file-document-outline',
  },
  harnesses: {
    id: 'harnesses',
    kind: 'Harness',
    plural: 'harnesses',
    group: KAGENT_GROUP,
    version: KAGENT_VERSION,
    namespaced: true,
    label: 'Harnesses',
    icon: 'mdi:cog-outline',
  },
  modelconfigs: {
    id: 'modelconfigs',
    kind: 'ModelConfig',
    plural: 'modelconfigs',
    group: KAGENT_GROUP,
    version: KAGENT_VERSION,
    namespaced: true,
    label: 'Model configs',
    icon: 'mdi:brain',
  },
  egresspolicies: {
    id: 'egresspolicies',
    kind: 'EgressPolicy',
    plural: 'egresspolicies',
    group: KAGENT_GROUP,
    version: KAGENT_VERSION,
    namespaced: true,
    label: 'Egress policies',
    icon: 'mdi:shield-outline',
  },
  remotemcpservers: {
    id: 'remotemcpservers',
    kind: 'RemoteMCPServer',
    plural: 'remotemcpservers',
    group: KAGENT_GROUP,
    version: KAGENT_VERSION,
    namespaced: true,
    label: 'Remote MCP servers',
    icon: 'mdi:lan-connect',
  },
  workerpools: {
    id: 'workerpools',
    kind: 'WorkerPool',
    plural: 'workerpools',
    group: ATE_GROUP,
    version: ATE_VERSION,
    namespaced: true,
    label: 'Worker pools',
    icon: 'mdi:server-outline',
  },
  sandboxconfigs: {
    id: 'sandboxconfigs',
    kind: 'SandboxConfig',
    plural: 'sandboxconfigs',
    group: ATE_GROUP,
    version: ATE_VERSION,
    namespaced: false,
    label: 'Sandbox configs',
    icon: 'mdi:cube-outline',
  },
};

export const namespacedResources = (Object.values(resources) as ResourceDescriptor[]).filter(
  item => item.namespaced
);

export function resourcePath(descriptor: ResourceDescriptor, namespace?: string, name?: string) {
  const base = `/apis/${descriptor.group}/${descriptor.version}`;
  const namespaced =
    descriptor.namespaced && namespace ? `/namespaces/${encodeURIComponent(namespace)}` : '';
  const named = name ? `/${encodeURIComponent(name)}` : '';
  return `${base}${namespaced}/${descriptor.plural}${named}`;
}

export function conditionStatus(item: Manifest, type = 'Ready') {
  return item.status?.conditions?.find(condition => condition.type === type)?.status || 'Unknown';
}

export function readyLabel(item: Manifest) {
  if (item.kind === 'RemoteMCPServer') return conditionStatus(item, 'Accepted');
  if (item.kind === 'WorkerPool') {
    const resolved = item.status?.sandboxClasses?.[0]?.conditions?.find(
      (condition: Condition) => condition.type === 'Resolved'
    )?.status;
    return (
      resolved ||
      (item.status?.readyReplicas !== undefined ? String(item.status.readyReplicas) : 'Unknown')
    );
  }
  if (item.kind === 'SandboxConfig') return item.spec?.defaultVersion || '—';
  if (item.kind === 'ModelConfig') return item.spec?.model || '—';
  return conditionStatus(item, 'Ready');
}

export function specSummary(item: Manifest): { label: string; value: string }[] {
  const spec = item.spec || {};
  switch (item.kind) {
    case 'Agent':
      return [
        {
          label: 'Template',
          value: spec.template?.ref?.name
            ? `ref/${spec.template.ref.name}`
            : spec.template?.inline
            ? 'inline'
            : '—',
        },
        { label: 'Harness', value: spec.harnessRef?.name || '—' },
        {
          label: 'Egress policies',
          value:
            (spec.egressPolicyRefs || []).map((ref: { name?: string }) => ref.name).join(', ') ||
            '—',
        },
        { label: 'Desired revision', value: item.status?.desiredRevision || '—' },
        { label: 'Successful revision', value: item.status?.latestSuccessfulRevision || '—' },
      ];
    case 'AgentTemplate':
      return [
        { label: 'Model config', value: spec.modelConfig?.name || '—' },
        { label: 'Description', value: spec.description || '—' },
        { label: 'Tools', value: String((spec.tools || []).length) },
        { label: 'Skills', value: String((spec.skills || []).length) },
      ];
    case 'Harness':
      return [
        {
          label: 'Runtime',
          value: spec.kagent
            ? 'kagent'
            : spec.codex
            ? 'codex'
            : spec.claude
            ? 'claude'
            : spec.byo
            ? 'byo'
            : '—',
        },
        { label: 'Worker pool', value: spec.substrate?.workerPoolRef?.name || '—' },
        { label: 'Snapshots', value: spec.substrate?.snapshotPolicy?.location || '—' },
        { label: 'Image', value: spec.workload?.image || 'release default' },
        {
          label: 'Memory model',
          value: spec.kagent?.memory?.modelConfigRef?.name || 'disabled',
        },
      ];
    case 'ModelConfig':
      return [
        { label: 'Provider', value: spec.provider || 'OpenAI' },
        { label: 'Model', value: spec.model || '—' },
        { label: 'Streaming', value: spec.stream === false ? 'disabled' : 'enabled' },
      ];
    case 'EgressPolicy':
      return [
        {
          label: 'Destinations',
          value:
            (spec.destinations || []).map((item: { origin?: string }) => item.origin).join(', ') ||
            '—',
        },
      ];
    case 'RemoteMCPServer':
      return [
        { label: 'Protocol', value: spec.protocol || 'STREAMABLE_HTTP' },
        { label: 'URL', value: spec.url || '—' },
        { label: 'Description', value: spec.description || '—' },
      ];
    case 'WorkerPool':
      return [
        { label: 'Replicas', value: String(spec.replicas ?? '—') },
        { label: 'Ready', value: String(item.status?.readyReplicas ?? '—') },
        { label: 'Image', value: spec.workerImage || '—' },
        {
          label: 'Sandbox class',
          value: spec.sandboxClasses?.[0]?.name || '—',
        },
        {
          label: 'Sandbox config',
          value:
            spec.sandboxClasses?.[0]?.configRef?.name ||
            item.status?.sandboxClasses?.[0]?.configRef?.name ||
            'class default',
        },
      ];
    case 'SandboxConfig':
      return [
        { label: 'Class', value: spec.sandboxClass || 'gvisor' },
        { label: 'Default version', value: spec.defaultVersion || '—' },
        { label: 'Versions', value: String((spec.versions || []).length) },
      ];
    default:
      return [];
  }
}

export function errorMessage(error: unknown) {
  if (!error) return 'Unknown error';
  if (typeof error === 'string') return error;
  const value = error as { message?: string; status?: number };
  if (value.status && value.message) return `${value.message} (${value.status})`;
  return value.message || String(error);
}

export function age(timestamp?: string) {
  if (!timestamp) return '—';
  const delta = Date.now() - new Date(timestamp).getTime();
  if (!Number.isFinite(delta) || delta < 0) return timestamp;
  const minutes = Math.floor(delta / 60000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export function normalizeProxyBase(value?: string) {
  const raw = (value || DEFAULT_PROXY_BASE).trim() || DEFAULT_PROXY_BASE;
  if (!raw.startsWith('/')) throw new Error('Proxy base path must start with /.');
  if (raw.includes('://') || raw.includes('..'))
    throw new Error('Proxy base path must be a same-origin path.');
  return raw.replace(/\/+$/, '') || DEFAULT_PROXY_BASE;
}

/** Intersect Headlamp's namespace filter with namespaces the user can actually query. */
export function resolveQueryNamespaces(selected: string[], accessible: string[]): string[] {
  const unique = [...new Set(accessible.filter(Boolean))].sort();
  if (!selected.length) return unique;
  return unique.filter(name => selected.includes(name));
}

export function normalizeRuntimeMode(value?: string): RuntimeMode {
  return value === 'proxy' ? 'proxy' : DEFAULT_RUNTIME_MODE;
}

export function chatAccess(permissions: {
  get?: boolean;
  update?: boolean;
  chatCreate?: boolean;
  mode?: RuntimeMode;
}) {
  const mode = permissions.mode || DEFAULT_RUNTIME_MODE;
  const canChat =
    mode === 'proxy'
      ? permissions.update === true
      : permissions.update === true && permissions.chatCreate === true;
  if (canChat) return 'chat' as const;
  if (permissions.get) return 'readonly' as const;
  return 'denied' as const;
}

export function sessionRenameAccess(permissions: {
  update?: boolean;
  sessionsCreate?: boolean;
  mode?: RuntimeMode;
}) {
  const mode = permissions.mode || DEFAULT_RUNTIME_MODE;
  if (permissions.update !== true) return false;
  if (mode === 'proxy') return true;
  return permissions.sessionsCreate === true;
}

export function sessionRenameDeniedMessage(namespace: string | undefined, mode: RuntimeMode) {
  if (mode === 'proxy') {
    return `Renaming a session requires update permission on agents.api.kagent.dev in ${namespace}.`;
  }
  return `Renaming a session requires update permission on agents.api.kagent.dev and create permission on agents/sessions.subresources.kagent.dev in ${namespace}.`;
}

export function chatDeniedMessage(namespace: string | undefined, mode: RuntimeMode) {
  if (mode === 'proxy') {
    return `Chat requires update permission on agents.api.kagent.dev in ${namespace}. You can still inspect this Agent`;
  }
  return `Chat requires update permission on agents.api.kagent.dev and create permission on agents/chat.subresources.kagent.dev in ${namespace}. You can still inspect this Agent`;
}

export function subresourcesUnavailableMessage() {
  return `The ${SUBRESOURCES_API} APIService is not installed in this cluster. Install the aggregated API server, or switch Settings → Plugins → kagent to a same-origin reverse proxy path.`;
}

export function writeControlsAllowed(permissions: {
  create?: boolean;
  update?: boolean;
  delete?: boolean;
}) {
  return {
    create: permissions.create === true,
    update: permissions.update === true,
    delete: permissions.delete === true,
  };
}
