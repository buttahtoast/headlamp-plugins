import { Utils } from '@kinvolk/headlamp-plugin/lib';
import {
  ActionButton,
  BackLink,
  DateLabel,
  EditorDialog,
  EmptyContent,
  Link,
  Loader,
  NameValueTable,
  ObjectEventList,
  Resource,
  ResourceListView,
  SectionBox,
  SectionHeader,
  SimpleTable,
  StatusLabel,
  Tabs,
} from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import { useCluster } from '@kinvolk/headlamp-plugin/lib/k8s';
import { KubeObject } from '@kinvolk/headlamp-plugin/lib/k8s/cluster';
import { Alert, Button, Stack, Tooltip, Typography } from '@mui/material';
import { ReactNode, useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { useHistory, useParams } from 'react-router-dom';
import { listSessionTasks } from './a2a';
import {
  allowed,
  discoverAccessibleNamespaces,
  listResources,
  resourcePermissions,
  saveResource,
} from './api';
import {
  clusterRoutePath,
  readAgentTab,
  readChatSession,
  writeAgentTab,
  writeChatSession,
} from './chat';
import { AgentChat, openDedicatedChatPage } from './ChatPanel';
import { connectCall, services } from './connect';
import { decodeCreator, looksLikeHash, readyDisplay, shortenId, statusTone } from './display';
import {
  errorMessage,
  Manifest,
  readyLabel,
  ResourceDescriptor,
  ResourceId,
  resources,
  specSummary,
  SUBRESOURCES_GROUP,
  subresourcesUnavailableMessage,
  writeControlsAllowed,
} from './model';
import { resourceClasses } from './resources';
import { currentProxyBase, currentRuntimeMode } from './settings';
import { resolveClusterToken } from './token';
import { probeSubresourcesApi, RuntimeClient } from './transport';

type View = 'overview' | ResourceId;
type KagentObject = InstanceType<(typeof resourceClasses)[ResourceId]>;

function clusterToken(cluster: string) {
  return resolveClusterToken(cluster, name => Utils.auth.getToken(name));
}

function runtimeClient(cluster: string, item: Manifest): RuntimeClient {
  return {
    mode: currentRuntimeMode(),
    cluster,
    namespace: item.metadata.namespace || '',
    name: item.metadata.name,
    proxyBase: currentProxyBase(),
    token: clusterToken(cluster),
  };
}

function displayValue(value: unknown) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return JSON.stringify(value);
}

function asKubeObject(descriptor: ResourceDescriptor, item: Manifest, cluster: string) {
  const object = new resourceClasses[descriptor.id](item as never) as KagentObject;
  object.cluster = cluster;
  return object;
}

function useSelectedNamespaces() {
  const namespaceSet = useSelector(
    ({ filter }: { filter?: { namespaces?: Set<string> | string[] } }) => filter?.namespaces
  );
  return useMemo(() => {
    if (!namespaceSet) return [];
    return [...namespaceSet].filter(Boolean).sort();
  }, [namespaceSet]);
}

function StatusText({ value }: { value?: string | null }) {
  const label = readyDisplay(value);
  return <StatusLabel status={statusTone(value) || statusTone(label)}>{label}</StatusLabel>;
}

function CopyableValue({ value, size = 12 }: { value?: string | null; size?: number }) {
  if (!value) return <>—</>;
  const shortened = looksLikeHash(value) || value.length > size + 4;
  return (
    <Stack direction="row" spacing={0.5} alignItems="center" sx={{ minWidth: 0 }}>
      <Tooltip title={value}>
        <Typography
          component="span"
          variant="body2"
          sx={{ fontFamily: shortened ? 'monospace' : 'inherit' }}
        >
          {shortened ? shortenId(value, size) : value}
        </Typography>
      </Tooltip>
      {shortened && (
        <ActionButton
          description="Copy"
          icon="mdi:content-copy"
          onClick={() => {
            void navigator.clipboard?.writeText(value);
          }}
        />
      )}
    </Stack>
  );
}

function CreatorValue({ value }: { value?: string | null }) {
  const creator = decodeCreator(value);
  if (creator.display === '—') return <>—</>;
  return (
    <Tooltip title={creator.detail || creator.display}>
      <Typography component="span" variant="body2">
        {creator.display}
      </Typography>
    </Tooltip>
  );
}

function NamedLink({
  descriptor,
  name,
  namespace,
}: {
  descriptor: ResourceDescriptor;
  name?: string;
  namespace?: string;
}) {
  if (!name) return <>—</>;
  const params = descriptor.namespaced ? { namespace: namespace || '', name } : { name };
  return (
    <Link routeName={`kagent-${descriptor.kind.toLowerCase()}`} params={params}>
      {name}
    </Link>
  );
}

function specValue(item: Manifest, label: string, value: string): ReactNode {
  if (!value || value === '—') return '—';
  if (label === 'Desired revision' || label === 'Successful revision' || looksLikeHash(value)) {
    return <CopyableValue value={value} size={12} />;
  }
  const namespace = item.metadata.namespace;
  if (item.kind === 'Agent' && label === 'Template' && value.startsWith('ref/')) {
    return (
      <NamedLink
        descriptor={resources.agenttemplates}
        name={value.slice(4)}
        namespace={namespace}
      />
    );
  }
  if (item.kind === 'Agent' && label === 'Harness') {
    return <NamedLink descriptor={resources.harnesses} name={value} namespace={namespace} />;
  }
  if (item.kind === 'AgentTemplate' && label === 'Model config') {
    return <NamedLink descriptor={resources.modelconfigs} name={value} namespace={namespace} />;
  }
  if (item.kind === 'Harness' && label === 'Worker pool') {
    return <NamedLink descriptor={resources.workerpools} name={value} namespace={namespace} />;
  }
  if (item.kind === 'Harness' && label === 'Memory model' && value !== 'disabled') {
    return <NamedLink descriptor={resources.modelconfigs} name={value} namespace={namespace} />;
  }
  return value;
}

export function KagentPage({ view, detail }: { view: View; detail?: boolean }) {
  const cluster = useCluster();
  return cluster ? (
    <Page
      key={`${cluster}-${view}-${detail ? 'd' : 'l'}`}
      cluster={cluster}
      view={view}
      detail={detail}
    />
  ) : (
    <Alert severity="info">Select a cluster to use kagent.</Alert>
  );
}

function Page({ cluster, view, detail }: { cluster: string; view: View; detail?: boolean }) {
  const params = useParams<{ namespace?: string; name?: string }>();
  const descriptor = view === 'overview' ? undefined : resources[view];

  if (detail && descriptor && params.name) {
    return <DetailPage cluster={cluster} descriptor={descriptor} />;
  }

  return <ListPage cluster={cluster} view={view} descriptor={descriptor} />;
}

function ListPage({
  cluster,
  view,
  descriptor,
}: {
  cluster: string;
  view: View;
  descriptor?: ResourceDescriptor;
}) {
  const [namespaces, setNamespaces] = useState<string[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [items, setItems] = useState<Manifest[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [createItem, setCreateItem] = useState<Manifest | null>(null);
  const [createError, setCreateError] = useState('');
  const [canCreate, setCanCreate] = useState(false);
  const selected = useSelectedNamespaces();

  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      setLoading(true);
      const discovered = await discoverAccessibleNamespaces(cluster, selected);
      if (abort.signal.aborted) return;
      setNamespaces(discovered.namespaces);
      setNotes(discovered.notes);
      if (!descriptor) {
        const results = await Promise.all(
          Object.values(resources).map(item =>
            listResources(cluster, item, discovered.namespaces, abort.signal)
          )
        );
        if (abort.signal.aborted) return;
        setItems(results.flatMap(result => result.items));
        setErrors(results.flatMap(result => result.errors));
      } else {
        const result = await listResources(
          cluster,
          descriptor,
          discovered.namespaces,
          abort.signal
        );
        if (!abort.signal.aborted) {
          setItems(result.items);
          setErrors(result.errors);
        }
      }
      if (!abort.signal.aborted) setLoading(false);
    }
    void load();
    if (descriptor) {
      void discoverAccessibleNamespaces(cluster, selected).then(discovered => {
        const namespace = descriptor.namespaced
          ? selected[0] || discovered.namespaces[0]
          : undefined;
        return resourcePermissions(cluster, descriptor, namespace).then(result => {
          if (!abort.signal.aborted) setCanCreate(writeControlsAllowed(result).create);
        });
      });
    } else {
      setCanCreate(false);
    }
    return () => abort.abort();
  }, [cluster, view, revision, descriptor, selected]);

  const kubeItems = useMemo(
    () => (descriptor ? items.map(item => asKubeObject(descriptor, item, cluster)) : []),
    [cluster, descriptor, items]
  );

  const createAction =
    canCreate && descriptor ? (
      <ActionButton
        key="create"
        description={`Create ${descriptor.kind}`}
        icon="mdi:plus"
        onClick={() => {
          setCreateItem({
            apiVersion: `${descriptor.group}/${descriptor.version}`,
            kind: descriptor.kind,
            metadata: {
              name: '',
              ...(descriptor.namespaced
                ? { namespace: selected[0] || namespaces[0] || 'default' }
                : {}),
            },
            spec: {},
          });
          setCreateError('');
          setCreateOpen(true);
        }}
      />
    ) : null;

  return (
    <>
      {notes.map(note => (
        <Alert key={note} severity="info" sx={{ mb: 1 }}>
          {note}
        </Alert>
      ))}
      {view === 'overview' ? (
        <SectionBox title="kagent">
          {loading && <Loader title="Loading kagent resources" />}
          {errors.map(error => (
            <Alert key={error} severity="warning" sx={{ mb: 1 }}>
              {error}
            </Alert>
          ))}
          <Overview items={items} />
        </SectionBox>
      ) : (
        descriptor && (
          <ResourceListView
            title={descriptor.label}
            id={`kagent-${descriptor.id}`}
            data={loading ? null : kubeItems}
            errorMessage={errors[0] || null}
            errors={undefined}
            headerProps={{
              noNamespaceFilter: !descriptor.namespaced,
              titleSideActions: createAction ? [createAction] : [],
            }}
            columns={[
              {
                id: 'name',
                label: 'Name',
                getValue: (item: KagentObject) => item.metadata.name,
                render: (item: KagentObject) => (
                  <Link
                    routeName={`kagent-${descriptor.kind.toLowerCase()}`}
                    params={
                      descriptor.namespaced
                        ? {
                            namespace: item.metadata.namespace!,
                            name: item.metadata.name,
                          }
                        : { name: item.metadata.name }
                    }
                  >
                    {item.metadata.name}
                  </Link>
                ),
              },
              ...(descriptor.namespaced ? (['namespace'] as const) : []),
              {
                id: 'summary',
                label: descriptor.kind === 'Agent' ? 'Template' : 'Summary',
                getValue: (item: KagentObject) => {
                  const summary = specSummary(item.jsonData as Manifest)[0]?.value || '—';
                  return summary.startsWith('ref/') ? summary.slice(4) : summary;
                },
              },
              {
                id: 'status',
                label: 'Status',
                getValue: (item: KagentObject) =>
                  readyDisplay(readyLabel(item.jsonData as Manifest)),
                render: (item: KagentObject) => (
                  <StatusText value={readyLabel(item.jsonData as Manifest)} />
                ),
              },
              'age',
            ]}
          />
        )
      )}
      {createOpen && descriptor && (
        <EditorDialog
          open={createOpen}
          item={createItem}
          title={`Create ${descriptor.kind}`}
          errorMessage={createError}
          allowToHideManagedFields
          onClose={() => setCreateOpen(false)}
          onSave={async value => {
            try {
              const parsed = (Array.isArray(value) ? value[0] : value) as Manifest;
              await saveResource(cluster, descriptor, parsed);
              setCreateOpen(false);
              setRevision(current => current + 1);
            } catch (error) {
              setCreateError(errorMessage(error));
            }
          }}
        />
      )}
    </>
  );
}

function Overview({ items }: { items: Manifest[] }) {
  const counts = Object.values(resources).map(descriptor => ({
    descriptor,
    count: items.filter(item => item.kind === descriptor.kind).length,
  }));
  if (!counts.length) {
    return <EmptyContent>No kagent resources found.</EmptyContent>;
  }
  return (
    <SimpleTable
      columns={[
        {
          label: 'Resource',
          getter: (row: (typeof counts)[number]) => (
            <Link routeName={`kagent-${row.descriptor.id}`}>{row.descriptor.label}</Link>
          ),
        },
        {
          label: 'API',
          getter: (row: (typeof counts)[number]) =>
            `${row.descriptor.group}/${row.descriptor.version}`,
        },
        { label: 'Count', getter: (row: (typeof counts)[number]) => row.count },
      ]}
      data={counts}
      emptyMessage="No kagent resources found."
    />
  );
}

function DetailPage({ cluster, descriptor }: { cluster: string; descriptor: ResourceDescriptor }) {
  const params = useParams<{ namespace?: string; name?: string }>();
  const [item, setItem] = useState<Manifest>();
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [subresourcesAvailable, setSubresourcesAvailable] = useState(true);
  const mode = currentRuntimeMode();
  const ResourceClass = resourceClasses[descriptor.id];
  const [agentResource, agentError] = ResourceClass.useGet(
    params.name!,
    descriptor.namespaced ? params.namespace : undefined,
    { cluster }
  );

  useEffect(() => {
    if (descriptor.kind === 'Agent' && agentResource) {
      setItem(agentResource.jsonData as Manifest);
    }
  }, [agentResource, descriptor.kind]);

  useEffect(() => {
    if (!item) return;
    void resourcePermissions(cluster, descriptor, item.metadata.namespace, item.metadata.name).then(
      async result => {
        const chatCreate =
          mode === 'subresources'
            ? await allowed(cluster, {
                group: SUBRESOURCES_GROUP,
                resource: 'agents/chat',
                verb: 'create',
                namespace: item.metadata.namespace,
                name: item.metadata.name,
              })
            : true;
        const sessionsCreate =
          mode === 'subresources'
            ? await allowed(cluster, {
                group: SUBRESOURCES_GROUP,
                resource: 'agents/sessions',
                verb: 'create',
                namespace: item.metadata.namespace,
                name: item.metadata.name,
              })
            : true;
        setPermissions({ ...result, chatCreate, sessionsCreate });
      }
    );
    if (descriptor.kind === 'Agent' && mode === 'subresources') {
      void probeSubresourcesApi(cluster, clusterToken(cluster)).then(result => {
        setSubresourcesAvailable(result.available);
      });
    } else {
      setSubresourcesAvailable(true);
    }
  }, [cluster, descriptor, item, mode]);

  return (
    <>
      {descriptor.kind === 'Agent' && mode === 'subresources' && !subresourcesAvailable && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {subresourcesUnavailableMessage()}
        </Alert>
      )}
      {descriptor.kind === 'Agent' ? (
        <AgentDetailView
          cluster={cluster}
          descriptor={descriptor}
          resource={agentResource}
          error={agentError}
          permissions={permissions}
        />
      ) : (
        <Resource.DetailsGrid
          resourceType={ResourceClass}
          name={params.name!}
          namespace={descriptor.namespaced ? params.namespace : undefined}
          cluster={cluster}
          withEvents
          backLink={clusterRoutePath(cluster, `/kagent/${descriptor.id}`)}
          onResourceUpdate={resource => {
            if (resource) setItem(resource.jsonData as Manifest);
          }}
          extraInfo={resource => {
            if (!resource) return [];
            const manifest = resource.jsonData as Manifest;
            return [
              {
                name: 'Status',
                value: <StatusText value={readyLabel(manifest)} />,
              },
              ...specSummary(manifest).map(row => ({
                name: row.label,
                value: specValue(manifest, row.label, row.value),
              })),
            ];
          }}
          extraSections={resource => {
            if (!resource) return [];
            const manifest = resource.jsonData as Manifest;
            const sections: ReactNode[] = [];
            if (manifest.status?.warnings?.length) {
              sections.push(
                <Alert key="warnings" severity="warning">
                  {manifest.status.warnings.join(' ')}
                </Alert>
              );
            }
            if (manifest.status?.conditions?.length) {
              sections.push(
                <Resource.ConditionsSection key="conditions" resource={resource.jsonData} />
              );
            }
            return sections;
          }}
        />
      )}
    </>
  );
}

function extraInfoRows(resource: KubeObject) {
  const manifest = resource.jsonData as Manifest;
  return [
    {
      name: 'Status',
      value: <StatusText value={readyLabel(manifest)} />,
    },
    ...specSummary(manifest).map(row => ({
      name: row.label,
      value: specValue(manifest, row.label, row.value),
    })),
  ];
}

function AgentDetailView({
  cluster,
  descriptor,
  resource,
  error,
  permissions,
}: {
  cluster: string;
  descriptor: ResourceDescriptor;
  resource: KubeObject | null;
  error: { toString(): string } | null;
  permissions: Record<string, boolean>;
}) {
  const item = resource?.jsonData as Manifest | undefined;
  return (
    <Resource.PageGrid>
      <BackLink to={clusterRoutePath(cluster, `/kagent/${descriptor.id}`)} />
      <SectionHeader
        title={resource ? `${descriptor.kind}: ${resource.metadata.name}` : descriptor.kind}
        titleSideActions={
          resource ? [<Resource.CopyButton key="copy" text={resource.metadata.name} />] : []
        }
        actions={
          resource
            ? [
                permissions.update ? (
                  <Resource.EditButton key="edit" item={resource} />
                ) : (
                  <Resource.ViewButton key="view" item={resource} />
                ),
                permissions.delete ? <Resource.DeleteButton key="delete" item={resource} /> : null,
              ]
            : []
        }
      />
      {!resource && !error && <Loader title="Loading resource data" />}
      {error && !resource && <Alert severity="error">{error.toString()}</Alert>}
      {resource && item && (
        <AgentTabs cluster={cluster} item={item} permissions={permissions} resource={resource} />
      )}
    </Resource.PageGrid>
  );
}

const AGENT_TAB_IDS = [
  'overview',
  'chat',
  'sessions',
  'tasks',
  'memory',
  'schedules',
  'sandboxes',
  'checkpoints',
] as const;

function AgentTabs({
  cluster,
  item,
  permissions,
  resource,
}: {
  cluster: string;
  item: Manifest;
  permissions: Record<string, boolean>;
  resource: KubeObject;
}) {
  const history = useHistory();
  const storedTab = readAgentTab(cluster, item.metadata.namespace!, item.metadata.name);
  const defaultIndex = Math.max(
    0,
    AGENT_TAB_IDS.indexOf((storedTab as (typeof AGENT_TAB_IDS)[number]) || 'overview')
  );
  return (
    <Tabs
      ariaLabel="Agent views"
      defaultIndex={defaultIndex}
      onTabChanged={index => {
        const tab = AGENT_TAB_IDS[index];
        if (tab) writeAgentTab(cluster, item.metadata.namespace!, item.metadata.name, tab);
      }}
      tabs={[
        {
          label: 'Overview',
          component: (
            <Stack spacing={2}>
              <SectionBox>
                <Resource.MetadataDisplay resource={resource} extraRows={extraInfoRows(resource)} />
              </SectionBox>
              {item.status?.warnings?.length ? (
                <Alert severity="warning">{item.status.warnings.join(' ')}</Alert>
              ) : null}
              {item.status?.conditions?.length ? (
                <Resource.ConditionsSection resource={resource.jsonData} />
              ) : (
                <EmptyContent>No conditions reported.</EmptyContent>
              )}
              <ObjectEventList object={resource} />
            </Stack>
          ),
        },
        {
          label: 'Chat',
          component: (
            <AgentChat
              item={item}
              permissions={permissions}
              client={runtimeClient(cluster, item)}
              onOpenChatPage={() => {
                history.push(
                  openDedicatedChatPage(
                    cluster,
                    item.metadata.namespace!,
                    item.metadata.name,
                    readChatSession(cluster, item.metadata.namespace!, item.metadata.name)
                  )
                );
              }}
            />
          ),
        },
        {
          label: 'Sessions',
          component: <RuntimePanel cluster={cluster} item={item} tab="sessions" />,
        },
        {
          label: 'Tasks',
          component: <RuntimePanel cluster={cluster} item={item} tab="tasks" />,
        },
        {
          label: 'Memory',
          component: <RuntimePanel cluster={cluster} item={item} tab="memory" />,
        },
        {
          label: 'Scheduled runs',
          component: <RuntimePanel cluster={cluster} item={item} tab="schedules" />,
        },
        {
          label: 'Sandboxes',
          component: <RuntimePanel cluster={cluster} item={item} tab="sandboxes" />,
        },
        {
          label: 'Checkpoints',
          component: <RuntimePanel cluster={cluster} item={item} tab="checkpoints" />,
        },
      ]}
    />
  );
}

function RuntimePanel({ cluster, item, tab }: { cluster: string; item: Manifest; tab: string }) {
  const [rows, setRows] = useState<any[]>([]);
  const [detail, setDetail] = useState<any>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [sessionId, setSessionId] = useState(
    () => readChatSession(cluster, item.metadata.namespace!, item.metadata.name) || ''
  );
  const history = useHistory();
  const client = runtimeClient(cluster, item);
  const agent = useMemo(
    () => ({ namespace: item.metadata.namespace, name: item.metadata.name }),
    [item.metadata.namespace, item.metadata.name]
  );
  const scoped = client.mode === 'subresources';

  useEffect(() => {
    const stored = readChatSession(cluster, agent.namespace!, agent.name);
    if (stored) setSessionId(stored);
  }, [agent, cluster]);

  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      setDetail(undefined);
      const activeSession = sessionId;
      try {
        if (tab === 'sessions') {
          const response = await connectCall<{ sessions?: any[] }>(
            client,
            client.token,
            {
              service: services.sessions,
              method: 'ListSessions',
              body: scoped ? {} : { agent: { namespace: agent.namespace, name: agent.name } },
            },
            abort.signal
          );
          setRows(response.sessions || []);
        } else if (tab === 'tasks') {
          if (!activeSession) {
            setRows([]);
            setError('Select a session on the Sessions tab, then return here to list tasks.');
          } else {
            const tasks = await listSessionTasks({
              client,
              namespace: agent.namespace!,
              name: agent.name,
              contextId: activeSession,
              token: client.token,
              signal: abort.signal,
            });
            setRows(tasks as any[]);
          }
        } else if (tab === 'memory') {
          const response = await connectCall<{ memories?: any[] }>(
            client,
            client.token,
            {
              service: services.memory,
              method: 'List',
              body: scoped ? {} : { agentName: `${agent.namespace}/${agent.name}` },
            },
            abort.signal
          );
          setRows(response.memories || []);
        } else if (tab === 'schedules') {
          const response = await connectCall<{ scheduledRuns?: any[] }>(
            client,
            client.token,
            { service: services.schedules, method: 'ListScheduledRuns', body: {} },
            abort.signal
          );
          setRows(
            (response.scheduledRuns || []).filter(
              run =>
                !run.agent ||
                (run.agent.namespace === agent.namespace && run.agent.name === agent.name)
            )
          );
        } else if (tab === 'sandboxes') {
          const response = await connectCall<{ sandboxes?: any[] }>(
            client,
            client.token,
            { service: services.sandboxes, method: 'ListSandboxes', body: {} },
            abort.signal
          );
          setRows(response.sandboxes || []);
        } else if (tab === 'checkpoints') {
          if (!activeSession) {
            setRows([]);
            setError('Select a session on the Sessions tab to inspect checkpoints.');
          } else {
            const response = await connectCall<{ checkpoints?: any[] }>(
              client,
              client.token,
              {
                service: services.checkpoints,
                method: 'ListCheckpoints',
                body: { sessionId: activeSession },
              },
              abort.signal
            );
            setRows(response.checkpoints || []);
          }
        }
      } catch (err) {
        if ((err as { name?: string }).name === 'AbortError' || abort.signal.aborted) return;
        setRows([]);
        setError(errorMessage(err));
      } finally {
        if (!abort.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => abort.abort();
  }, [
    tab,
    client.mode,
    client.cluster,
    client.namespace,
    client.name,
    client.proxyBase,
    client.token,
    agent,
    sessionId,
    scoped,
  ]);

  const emptyMessage =
    tab === 'sessions'
      ? 'No sessions returned.'
      : tab === 'tasks' || tab === 'checkpoints'
      ? sessionId
        ? 'No runtime records returned.'
        : 'No session selected.'
      : 'No runtime records returned.';

  return (
    <SectionBox
      title={
        tab === 'sessions'
          ? 'Sessions'
          : tab === 'tasks'
          ? 'Tasks'
          : tab === 'memory'
          ? 'Memory'
          : tab === 'schedules'
          ? 'Scheduled runs'
          : tab === 'sandboxes'
          ? 'Sandboxes'
          : 'Checkpoints'
      }
    >
      <Stack spacing={2}>
        {loading && <Loader title="Loading runtime data" />}
        {error && <Alert severity="warning">{error}</Alert>}
        {tab === 'sessions' ? (
          <SimpleTable
            columns={[
              {
                label: 'Session',
                getter: (row: any) => (
                  <Stack spacing={0.25}>
                    <Typography variant="body2">{row.name || 'Untitled session'}</Typography>
                    <CopyableValue value={row.id} size={8} />
                  </Stack>
                ),
              },
              {
                label: 'State',
                getter: (row: any) => <StatusText value={row.state} />,
              },
              {
                label: 'Creator',
                getter: (row: any) => <CreatorValue value={row.creator} />,
              },
              {
                label: 'Resume',
                getter: (row: any) => (
                  <Button
                    size="small"
                    onClick={() => {
                      writeChatSession(cluster, agent.namespace!, agent.name, row.id);
                      setSessionId(row.id);
                      history.push(
                        openDedicatedChatPage(cluster, agent.namespace!, agent.name, row.id)
                      );
                    }}
                  >
                    Use in chat
                  </Button>
                ),
              },
            ]}
            data={rows}
            emptyMessage={emptyMessage}
          />
        ) : (
          <SimpleTable
            columns={[
              {
                label: 'ID',
                getter: (row: any) => (
                  <Button
                    size="small"
                    onClick={() => setDetail(row)}
                    sx={{ textTransform: 'none' }}
                  >
                    <CopyableValue value={row.id || row.task?.id} size={8} />
                  </Button>
                ),
              },
              {
                label: 'Status',
                getter: (row: any) => (
                  <StatusText
                    value={row.state || row.task?.status?.state || row.status?.state || row.status}
                  />
                ),
              },
              {
                label: 'Summary',
                getter: (row: any) =>
                  displayValue(
                    row.content ||
                      row.config?.name ||
                      row.name ||
                      row.prompt ||
                      row.history?.[0]?.parts?.[0]?.text ||
                      row.task?.id
                  ),
              },
              {
                label: 'Updated',
                getter: (row: any) =>
                  row.updatedAt || row.updateTime || row.lastAccessTime ? (
                    <DateLabel date={row.updatedAt || row.updateTime || row.lastAccessTime} />
                  ) : (
                    '—'
                  ),
              },
            ]}
            data={rows}
            emptyMessage={emptyMessage}
          />
        )}
        {detail && (
          <SectionBox title="Record">
            <NameValueTable
              rows={Object.entries(detail).map(([name, value]) => ({
                name,
                value:
                  typeof value === 'string' && (looksLikeHash(value) || value.length > 24) ? (
                    <CopyableValue value={value} />
                  ) : (
                    displayValue(value)
                  ),
              }))}
            />
          </SectionBox>
        )}
      </Stack>
    </SectionBox>
  );
}
