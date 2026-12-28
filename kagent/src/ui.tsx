import { Utils } from '@kinvolk/headlamp-plugin/lib';
import { Link, SectionBox, SimpleTable } from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import { useCluster } from '@kinvolk/headlamp-plugin/lib/k8s';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { useHistory, useParams } from 'react-router-dom';
import YAML from 'yaml';
import { AgentCard, ChatTurn, fetchAgentCard, streamChat } from './a2a';
import {
  allowed,
  deleteResource,
  discoverAccessibleNamespaces,
  getObject,
  listResources,
  resourcePermissions,
  saveResource,
} from './api';
import { connectCall, services } from './connect';
import {
  age,
  chatAccess,
  chatDeniedMessage,
  errorMessage,
  Manifest,
  ResourceDescriptor,
  ResourceId,
  resources,
  specSummary,
  SUBRESOURCES_GROUP,
  subresourcesUnavailableMessage,
  writeControlsAllowed,
} from './model';
import { currentProxyBase, currentRuntimeMode } from './settings';
import { resolveClusterToken } from './token';
import { probeSubresourcesApi, RuntimeClient } from './transport';

type View = 'overview' | ResourceId;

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

function useSelectedNamespaces() {
  const namespaceSet = useSelector(
    ({ filter }: { filter?: { namespaces?: Set<string> | string[] } }) => filter?.namespaces
  );
  return useMemo(() => {
    if (!namespaceSet) return [];
    return [...namespaceSet].filter(Boolean).sort();
  }, [namespaceSet]);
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
  const history = useHistory();
  const params = useParams<{ namespace?: string; name?: string }>();
  const [namespaces, setNamespaces] = useState<string[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [items, setItems] = useState<Manifest[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [createYaml, setCreateYaml] = useState('');
  const [createError, setCreateError] = useState('');
  const [canCreate, setCanCreate] = useState(false);
  const descriptor = view === 'overview' ? undefined : resources[view];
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
      } else if (detail && params.name) {
        try {
          const object = await getObject(cluster, descriptor, params.name, params.namespace);
          if (!abort.signal.aborted) {
            setItems([object]);
            setErrors([]);
          }
        } catch (error) {
          if (!abort.signal.aborted) {
            setItems([]);
            setErrors([errorMessage(error)]);
          }
        }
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
  }, [cluster, view, detail, params.namespace, params.name, revision, descriptor, selected]);

  if (detail && descriptor && params.name) {
    return (
      <DetailPage
        cluster={cluster}
        descriptor={descriptor}
        item={items[0]}
        error={errors[0]}
        loading={loading}
        onChanged={() => setRevision(value => value + 1)}
      />
    );
  }

  return (
    <SectionBox
      title={descriptor ? descriptor.label : 'kagent'}
      headerProps={{
        titleSideActions: [
          canCreate && descriptor && (
            <Button
              key="create"
              onClick={() => {
                setCreateYaml(
                  YAML.stringify({
                    apiVersion: `${descriptor.group}/${descriptor.version}`,
                    kind: descriptor.kind,
                    metadata: {
                      name: '',
                      ...(descriptor.namespaced
                        ? { namespace: selected[0] || namespaces[0] || 'default' }
                        : {}),
                    },
                    spec: {},
                  })
                );
                setCreateError('');
                setCreateOpen(true);
              }}
            >
              Create
            </Button>
          ),
          <Button key="refresh" onClick={() => setRevision(value => value + 1)}>
            Refresh
          </Button>,
        ].filter(Boolean),
      }}
    >
      {loading && <LinearProgress />}
      {notes.map(note => (
        <Alert key={note} severity="info" sx={{ mb: 1 }}>
          {note}
        </Alert>
      ))}
      {errors.map(error => (
        <Alert key={error} severity="warning" sx={{ mb: 1 }}>
          {error}
        </Alert>
      ))}
      {view === 'overview' ? (
        <Overview items={items} namespaces={namespaces} />
      ) : (
        descriptor && (
          <ResourceTable
            descriptor={descriptor}
            items={items}
            onOpen={item =>
              history.push(
                descriptor.namespaced
                  ? `/kagent/${descriptor.id}/${item.metadata.namespace}/${item.metadata.name}`
                  : `/kagent/${descriptor.id}/${item.metadata.name}`
              )
            }
          />
        )
      )}
      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} fullWidth maxWidth="md">
        <DialogTitle>Create {descriptor?.kind}</DialogTitle>
        <DialogContent>
          {createError && (
            <Alert severity="error" sx={{ mb: 1 }}>
              {createError}
            </Alert>
          )}
          <TextField
            value={createYaml}
            onChange={event => setCreateYaml(event.target.value)}
            multiline
            minRows={16}
            fullWidth
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
          <Button
            onClick={async () => {
              if (!descriptor) return;
              try {
                await saveResource(cluster, descriptor, YAML.parse(createYaml) as Manifest);
                setCreateOpen(false);
                setRevision(value => value + 1);
              } catch (error) {
                setCreateError(errorMessage(error));
              }
            }}
          >
            Create
          </Button>
        </DialogActions>
      </Dialog>
    </SectionBox>
  );
}

function Overview({ items, namespaces }: { items: Manifest[]; namespaces: string[] }) {
  const counts = Object.values(resources).map(descriptor => ({
    descriptor,
    count: items.filter(item => item.kind === descriptor.kind).length,
  }));
  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        Namespaces queried:{' '}
        {namespaces.length ? namespaces.join(', ') : 'cluster-wide lists where permitted'}.
      </Typography>
      <SimpleTable
        columns={[
          { label: 'Resource', getter: (row: (typeof counts)[number]) => row.descriptor.label },
          {
            label: 'API',
            getter: (row: (typeof counts)[number]) =>
              `${row.descriptor.group}/${row.descriptor.version}`,
          },
          { label: 'Count', getter: (row: (typeof counts)[number]) => row.count },
          {
            label: 'Access',
            getter: () => 'Create, edit, and delete follow Kubernetes RBAC',
          },
        ]}
        data={counts}
      />
    </Stack>
  );
}

function ResourceTable({
  descriptor,
  items,
  onOpen,
}: {
  descriptor: ResourceDescriptor;
  items: Manifest[];
  onOpen: (item: Manifest) => void;
}) {
  return (
    <SimpleTable
      columns={[
        {
          label: 'Name',
          getter: (item: Manifest) => (
            <Link
              routeName={`kagent-${descriptor.kind.toLowerCase()}`}
              params={
                descriptor.namespaced
                  ? { namespace: item.metadata.namespace!, name: item.metadata.name }
                  : { name: item.metadata.name }
              }
            >
              {item.metadata.name}
            </Link>
          ),
        },
        ...(descriptor.namespaced
          ? [{ label: 'Namespace', getter: (item: Manifest) => item.metadata.namespace || '—' }]
          : []),
        {
          label: 'Summary',
          getter: (item: Manifest) => specSummary(item)[0]?.value || '—',
        },
        {
          label: 'Status',
          getter: (item: Manifest) => {
            const summary = specSummary(item);
            const status =
              item.status?.conditions?.find(
                (condition: { type: string }) => condition.type === 'Ready'
              )?.status ||
              item.status?.conditions?.find(
                (condition: { type: string }) => condition.type === 'Accepted'
              )?.status ||
              summary[0]?.value ||
              '—';
            return <Chip size="small" variant="outlined" label={String(status)} />;
          },
        },
        {
          label: 'Age',
          getter: (item: Manifest) => (
            <Button size="small" onClick={() => onOpen(item)}>
              {age(item.metadata.creationTimestamp)}
            </Button>
          ),
        },
      ]}
      data={items}
      emptyMessage={`No ${descriptor.label.toLowerCase()} found in the accessible namespaces.`}
    />
  );
}

function DetailPage({
  cluster,
  descriptor,
  item,
  error,
  loading,
  onChanged,
}: {
  cluster: string;
  descriptor: ResourceDescriptor;
  item?: Manifest;
  error?: string;
  loading: boolean;
  onChanged: () => void;
}) {
  const [tab, setTab] = useState(descriptor.kind === 'Agent' ? 'overview' : 'overview');
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [yamlOpen, setYamlOpen] = useState(false);
  const [yamlText, setYamlText] = useState('');
  const [actionError, setActionError] = useState('');
  const [subresourcesAvailable, setSubresourcesAvailable] = useState(true);
  const controls = writeControlsAllowed(permissions);
  const mode = currentRuntimeMode();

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
        setPermissions({ ...result, chatCreate });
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

  if (loading) return <LinearProgress />;
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!item) return <Alert severity="warning">Resource not found.</Alert>;

  const yaml = YAML.stringify(item);

  return (
    <SectionBox
      title={`${descriptor.kind}: ${item.metadata.name}`}
      headerProps={{
        titleSideActions: [
          controls.update && (
            <Button
              key="edit"
              onClick={() => {
                setYamlText(yaml);
                setYamlOpen(true);
              }}
            >
              Edit YAML
            </Button>
          ),
          controls.delete && (
            <Button
              key="delete"
              color="error"
              onClick={async () => {
                if (!window.confirm(`Delete ${item.metadata.name}?`)) return;
                try {
                  await deleteResource(cluster, descriptor, item);
                  onChanged();
                } catch (err) {
                  setActionError(errorMessage(err));
                }
              }}
            >
              Delete
            </Button>
          ),
        ].filter(Boolean),
      }}
    >
      {actionError && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {actionError}
        </Alert>
      )}
      {descriptor.kind === 'Agent' && mode === 'subresources' && !subresourcesAvailable && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {subresourcesUnavailableMessage()}
        </Alert>
      )}
      {descriptor.kind === 'Agent' && (
        <Tabs value={tab} onChange={(_event, value) => setTab(value)} sx={{ mb: 2 }}>
          <Tab value="overview" label="Overview" />
          <Tab value="chat" label="Chat" />
          <Tab value="sessions" label="Sessions" />
          <Tab value="tasks" label="Tasks" />
          <Tab value="memory" label="Memory" />
          <Tab value="schedules" label="Scheduled runs" />
          <Tab value="sandboxes" label="Sandboxes" />
          <Tab value="checkpoints" label="Checkpoints" />
        </Tabs>
      )}
      {tab === 'overview' && <OverviewDetail item={item} yaml={yaml} />}
      {descriptor.kind === 'Agent' && tab === 'chat' && (
        <AgentChat cluster={cluster} item={item} permissions={permissions} />
      )}
      {descriptor.kind === 'Agent' && tab !== 'overview' && tab !== 'chat' && (
        <RuntimePanel cluster={cluster} item={item} tab={tab} />
      )}
      <Dialog open={yamlOpen} onClose={() => setYamlOpen(false)} fullWidth maxWidth="md">
        <DialogTitle>Edit {item.metadata.name}</DialogTitle>
        <DialogContent>
          <TextField
            value={yamlText}
            onChange={event => setYamlText(event.target.value)}
            multiline
            minRows={18}
            fullWidth
            sx={{ mt: 1, fontFamily: 'monospace' }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setYamlOpen(false)}>Cancel</Button>
          <Button
            onClick={async () => {
              try {
                const parsed = YAML.parse(yamlText) as Manifest;
                await saveResource(cluster, descriptor, parsed, item);
                setYamlOpen(false);
                onChanged();
              } catch (err) {
                setActionError(errorMessage(err));
              }
            }}
          >
            Save
          </Button>
        </DialogActions>
      </Dialog>
    </SectionBox>
  );
}

function OverviewDetail({ item, yaml }: { item: Manifest; yaml: string }) {
  return (
    <Stack spacing={2}>
      <SimpleTable
        columns={[
          { label: 'Field', getter: (row: { label: string; value: string }) => row.label },
          { label: 'Value', getter: (row: { label: string; value: string }) => row.value },
        ]}
        data={[
          { label: 'Namespace', value: item.metadata.namespace || 'cluster' },
          { label: 'Created', value: item.metadata.creationTimestamp || '—' },
          ...specSummary(item),
        ]}
      />
      {!!item.status?.conditions?.length && (
        <SimpleTable
          columns={[
            { label: 'Condition', getter: (row: any) => row.type },
            { label: 'Status', getter: (row: any) => row.status },
            { label: 'Reason', getter: (row: any) => row.reason || '—' },
            { label: 'Message', getter: (row: any) => row.message || '—' },
          ]}
          data={item.status.conditions}
        />
      )}
      {!!item.status?.warnings?.length && (
        <Alert severity="warning">{item.status.warnings.join(' ')}</Alert>
      )}
      <Box
        component="pre"
        sx={{
          m: 0,
          p: 2,
          overflow: 'auto',
          bgcolor: 'action.hover',
          borderRadius: 1,
          fontSize: 12,
        }}
      >
        {yaml}
      </Box>
    </Stack>
  );
}

function AgentChat({
  cluster,
  item,
  permissions,
}: {
  cluster: string;
  item: Manifest;
  permissions: Record<string, boolean>;
}) {
  const mode = currentRuntimeMode();
  const access = chatAccess({ ...permissions, mode });
  const [card, setCard] = useState<AgentCard>();
  const [cardError, setCardError] = useState('');
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [busy, setBusy] = useState(false);
  const [contextId, setContextId] = useState<string | undefined>(
    () =>
      sessionStorage.getItem(`kagent-session:${item.metadata.namespace}/${item.metadata.name}`) ||
      undefined
  );
  const abortRef = useRef<AbortController>();
  const client = runtimeClient(cluster, item);

  useEffect(() => {
    const abort = new AbortController();
    fetchAgentCard(client, item.metadata.namespace!, item.metadata.name, client.token, abort.signal)
      .then(setCard)
      .catch(error => {
        if ((error as { name?: string }).name === 'AbortError' || abort.signal.aborted) return;
        setCardError(errorMessage(error));
      });
    return () => abort.abort();
  }, [client.mode, client.cluster, client.namespace, client.name, client.proxyBase, client.token]);

  async function send() {
    if (!input.trim() || access !== 'chat') return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setTurns(current => [
      ...current,
      { id: crypto.randomUUID(), role: 'user', text: input.trim() },
    ]);
    const text = input.trim();
    setInput('');
    try {
      await streamChat({
        client,
        namespace: item.metadata.namespace!,
        name: item.metadata.name,
        text,
        token: client.token,
        contextId,
        signal: controller.signal,
        onEvent: next => {
          setTurns(current => {
            const copy = [...current];
            for (const turn of next) {
              if (turn.role === 'agent' && copy.at(-1)?.role === 'agent') {
                copy[copy.length - 1] = {
                  ...copy[copy.length - 1],
                  text: copy[copy.length - 1].text + turn.text,
                };
              } else {
                copy.push(turn);
              }
            }
            return copy;
          });
        },
      });
    } catch (error) {
      if ((error as { name?: string }).name !== 'AbortError') {
        setTurns(current => [
          ...current,
          { id: crypto.randomUUID(), role: 'error', text: errorMessage(error) },
        ]);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack spacing={2}>
      {access !== 'chat' && (
        <Alert severity="warning">
          {chatDeniedMessage(item.metadata.namespace, mode)}
          {permissions.get ? ' and its agent card' : ''}.
        </Alert>
      )}
      {cardError && <Alert severity="warning">{cardError}</Alert>}
      {card && (
        <SimpleTable
          columns={[
            { label: 'Agent card', getter: (row: { label: string; value: string }) => row.label },
            { label: 'Value', getter: (row: { label: string; value: string }) => row.value },
          ]}
          data={[
            { label: 'Name', value: card.name || item.metadata.name },
            { label: 'Description', value: card.description || '—' },
            { label: 'Streaming', value: card.capabilities?.streaming ? 'yes' : 'no' },
            {
              label: 'Skills',
              value: (card.skills || []).map(skill => skill.name || skill.id).join(', ') || '—',
            },
          ]}
        />
      )}
      {contextId && (
        <Alert severity="info">
          Resuming session {contextId}.{' '}
          <Button
            size="small"
            onClick={() => {
              sessionStorage.removeItem(
                `kagent-session:${item.metadata.namespace}/${item.metadata.name}`
              );
              setContextId(undefined);
            }}
          >
            Start new session
          </Button>
        </Alert>
      )}
      <Stack spacing={1} sx={{ minHeight: 240 }}>
        {turns.map(turn => (
          <Box
            key={turn.id}
            sx={{
              p: 1.5,
              borderRadius: 1,
              bgcolor: turn.role === 'user' ? 'action.selected' : 'action.hover',
            }}
          >
            <Typography variant="caption" color="text.secondary">
              {turn.role}
            </Typography>
            <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
              {turn.text}
            </Typography>
          </Box>
        ))}
      </Stack>
      <Stack direction="row" spacing={1}>
        <TextField
          value={input}
          onChange={event => setInput(event.target.value)}
          placeholder="Message the agent"
          fullWidth
          disabled={access !== 'chat' || busy}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <Button
          variant="contained"
          onClick={() => void send()}
          disabled={access !== 'chat' || busy}
        >
          Send
        </Button>
        <Button onClick={() => abortRef.current?.abort()} disabled={!busy}>
          Cancel
        </Button>
      </Stack>
    </Stack>
  );
}

function RuntimePanel({ cluster, item, tab }: { cluster: string; item: Manifest; tab: string }) {
  const [rows, setRows] = useState<any[]>([]);
  const [detail, setDetail] = useState<any>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [sessionId, setSessionId] = useState('');
  const client = runtimeClient(cluster, item);
  const agent = useMemo(
    () => ({ namespace: item.metadata.namespace, name: item.metadata.name }),
    [item.metadata.namespace, item.metadata.name]
  );
  const scoped = client.mode === 'subresources';

  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      setDetail(undefined);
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
          if (!sessionId) {
            setRows([]);
            setError('Select a session on the Sessions tab, then return here to list tasks.');
          } else {
            const response = await connectCall<{ result?: { tasks?: any[] } }>(
              client,
              client.token,
              {
                service: services.tasks,
                method: 'ListTasks',
                body: { sessionId, request: { contextId: sessionId } },
              },
              abort.signal
            );
            setRows(response.result?.tasks || []);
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
          if (!sessionId) {
            setRows([]);
            setError('Select a session on the Sessions tab to inspect checkpoints.');
          } else {
            const response = await connectCall<{ checkpoints?: any[] }>(
              client,
              client.token,
              { service: services.checkpoints, method: 'ListCheckpoints', body: { sessionId } },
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

  useEffect(() => {
    const stored = sessionStorage.getItem(`kagent-session:${agent.namespace}/${agent.name}`);
    if (stored) setSessionId(stored);
  }, [agent]);

  return (
    <Stack spacing={2}>
      {loading && <LinearProgress />}
      {error && <Alert severity="warning">{error}</Alert>}
      {tab === 'sessions' && (
        <SimpleTable
          columns={[
            { label: 'Session', getter: (row: any) => row.name || row.id },
            { label: 'State', getter: (row: any) => row.state || '—' },
            { label: 'Creator', getter: (row: any) => row.creator || '—' },
            {
              label: 'Resume',
              getter: (row: any) => (
                <Button
                  size="small"
                  onClick={() => {
                    sessionStorage.setItem(
                      `kagent-session:${agent.namespace}/${agent.name}`,
                      row.id
                    );
                    setSessionId(row.id);
                  }}
                >
                  Use in chat
                </Button>
              ),
            },
          ]}
          data={rows}
          emptyMessage="No sessions returned."
        />
      )}
      {tab !== 'sessions' && (
        <SimpleTable
          columns={[
            {
              label: 'ID',
              getter: (row: any) => (
                <Button size="small" onClick={() => setDetail(row)}>
                  {row.id || row.task?.id || 'inspect'}
                </Button>
              ),
            },
            {
              label: 'Status',
              getter: (row: any) =>
                displayValue(
                  row.state || row.task?.status?.state || row.status?.state || row.status
                ),
            },
            {
              label: 'Summary',
              getter: (row: any) =>
                displayValue(
                  row.content || row.config?.name || row.name || row.prompt || row.task?.id
                ),
            },
          ]}
          data={rows}
          emptyMessage="No runtime records returned."
        />
      )}
      {detail && (
        <Box component="pre" sx={{ p: 2, bgcolor: 'action.hover', overflow: 'auto', fontSize: 12 }}>
          {JSON.stringify(detail, null, 2)}
        </Box>
      )}
    </Stack>
  );
}
