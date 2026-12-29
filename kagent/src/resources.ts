import { KubeObject, KubeObjectInterface } from '@kinvolk/headlamp-plugin/lib/k8s/cluster';
import { ATE_API, KAGENT_API } from './model';

interface KagentObject extends KubeObjectInterface {
  spec?: Record<string, any>;
  status?: Record<string, any>;
}

function namespacedClass(kind: string, apiName: string, apiVersion: string, route: string) {
  return class extends KubeObject<KagentObject> {
    static kind = kind;
    static apiName = apiName;
    static apiVersion = apiVersion;
    static isNamespaced = true;
    static get detailsRoute() {
      return route;
    }
  };
}

export const Agent = namespacedClass('Agent', 'agents', KAGENT_API, 'kagent-agent');
export const AgentTemplate = namespacedClass(
  'AgentTemplate',
  'agenttemplates',
  KAGENT_API,
  'kagent-agenttemplate'
);
export const Harness = namespacedClass('Harness', 'harnesses', KAGENT_API, 'kagent-harness');
export const ModelConfig = namespacedClass(
  'ModelConfig',
  'modelconfigs',
  KAGENT_API,
  'kagent-modelconfig'
);
export const EgressPolicy = namespacedClass(
  'EgressPolicy',
  'egresspolicies',
  KAGENT_API,
  'kagent-egresspolicy'
);
export const RemoteMCPServer = namespacedClass(
  'RemoteMCPServer',
  'remotemcpservers',
  KAGENT_API,
  'kagent-remotemcpserver'
);
export const WorkerPool = namespacedClass(
  'WorkerPool',
  'workerpools',
  ATE_API,
  'kagent-workerpool'
);

export class SandboxConfig extends KubeObject<KagentObject> {
  static kind = 'SandboxConfig';
  static apiName = 'sandboxconfigs';
  static apiVersion = ATE_API;
  static isNamespaced = false;
  static get detailsRoute() {
    return 'kagent-sandboxconfig';
  }
}

export const resourceClasses = {
  agents: Agent,
  agenttemplates: AgentTemplate,
  harnesses: Harness,
  modelconfigs: ModelConfig,
  egresspolicies: EgressPolicy,
  remotemcpservers: RemoteMCPServer,
  workerpools: WorkerPool,
  sandboxconfigs: SandboxConfig,
} as const;
