import { Utils } from '@kinvolk/headlamp-plugin/lib';
import { SectionBox } from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import { useCluster } from '@kinvolk/headlamp-plugin/lib/k8s';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  LinearProgress,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { useHistory, useLocation } from 'react-router-dom';
import { allowed, discoverAccessibleNamespaces, listResources, resourcePermissions } from './api';
import {
  chatPageHref,
  clusterRoutePath,
  readChatSession,
  readLastChatAgent,
  writeLastChatAgent,
} from './chat';
import { AgentChat } from './ChatPanel';
import { Manifest, resources, SUBRESOURCES_GROUP } from './model';
import { currentProxyBase, currentRuntimeMode } from './settings';
import { resolveClusterToken } from './token';
import { probeSubresourcesApi, RuntimeClient } from './transport';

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

function agentKey(item: Manifest) {
  return `${item.metadata.namespace || ''}/${item.metadata.name}`;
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

export function KagentChatPage() {
  const cluster = useCluster();
  return cluster ? (
    <ChatPage key={cluster} cluster={cluster} />
  ) : (
    <Alert severity="info">Select a cluster to use kagent Chat.</Alert>
  );
}

function ChatPage({ cluster }: { cluster: string }) {
  const history = useHistory();
  const location = useLocation();
  const selected = useSelectedNamespaces();
  const query = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const queryNamespace = query.get('namespace') || '';
  const queryName = query.get('name') || '';
  const querySession = query.get('session') || '';
  const [agents, setAgents] = useState<Manifest[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [subresourcesAvailable, setSubresourcesAvailable] = useState(true);
  const mode = currentRuntimeMode();

  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      setLoading(true);
      const discovered = await discoverAccessibleNamespaces(cluster, selected);
      if (abort.signal.aborted) return;
      setNotes(discovered.notes);
      const result = await listResources(
        cluster,
        resources.agents,
        discovered.namespaces,
        abort.signal
      );
      if (abort.signal.aborted) return;
      setAgents(
        result.items.slice().sort((left, right) => agentKey(left).localeCompare(agentKey(right)))
      );
      setErrors(result.errors.filter(error => !/\b403\b|forbidden/i.test(error)));
      setLoading(false);
    }
    void load();
    return () => abort.abort();
  }, [cluster, selected]);

  const chosen = useMemo(() => {
    if (queryNamespace && queryName) {
      const match = agents.find(
        item => item.metadata.namespace === queryNamespace && item.metadata.name === queryName
      );
      if (match) return match;
    }
    const remembered = readLastChatAgent(cluster);
    if (remembered) {
      const match = agents.find(
        item =>
          item.metadata.namespace === remembered.namespace && item.metadata.name === remembered.name
      );
      if (match) return match;
    }
    return agents[0];
  }, [agents, cluster, queryName, queryNamespace]);

  useEffect(() => {
    if (!chosen?.metadata.namespace) return;
    writeLastChatAgent(cluster, chosen.metadata.namespace, chosen.metadata.name);
    const session =
      querySession ||
      readChatSession(cluster, chosen.metadata.namespace, chosen.metadata.name) ||
      undefined;
    const next = chatPageHref(cluster, chosen.metadata.namespace, chosen.metadata.name, session);
    if (`${location.pathname}${location.search}` !== next) {
      history.replace(next);
    }
  }, [chosen, cluster, history, location.pathname, location.search, querySession]);

  useEffect(() => {
    if (!chosen) {
      setPermissions({});
      return;
    }
    void resourcePermissions(
      cluster,
      resources.agents,
      chosen.metadata.namespace,
      chosen.metadata.name
    ).then(async result => {
      const chatCreate =
        mode === 'subresources'
          ? await allowed(cluster, {
              group: SUBRESOURCES_GROUP,
              resource: 'agents/chat',
              verb: 'create',
              namespace: chosen.metadata.namespace,
              name: chosen.metadata.name,
            })
          : true;
      const sessionsCreate =
        mode === 'subresources'
          ? await allowed(cluster, {
              group: SUBRESOURCES_GROUP,
              resource: 'agents/sessions',
              verb: 'create',
              namespace: chosen.metadata.namespace,
              name: chosen.metadata.name,
            })
          : true;
      setPermissions({ ...result, chatCreate, sessionsCreate });
    });
    if (mode === 'subresources') {
      void probeSubresourcesApi(cluster, clusterToken(cluster)).then(result => {
        setSubresourcesAvailable(result.available);
      });
    } else {
      setSubresourcesAvailable(true);
    }
  }, [chosen, cluster, mode]);

  function selectAgent(item: Manifest | null) {
    if (!item?.metadata.namespace) return;
    writeLastChatAgent(cluster, item.metadata.namespace, item.metadata.name);
    const session = readChatSession(cluster, item.metadata.namespace, item.metadata.name);
    history.push(chatPageHref(cluster, item.metadata.namespace, item.metadata.name, session));
  }

  return (
    <SectionBox
      title="Chat"
      headerProps={{
        titleSideActions: [
          chosen && (
            <Button
              key="agent"
              onClick={() =>
                history.push(
                  clusterRoutePath(
                    cluster,
                    `/kagent/agents/${chosen.metadata.namespace}/${chosen.metadata.name}`
                  )
                )
              }
            >
              Open Agent
            </Button>
          ),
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
      {mode === 'subresources' && !subresourcesAvailable && (
        <Alert severity="warning" sx={{ mb: 1 }}>
          The subresources.kagent.dev/v1alpha3 APIService is not installed in this cluster.
        </Alert>
      )}
      <Stack spacing={1.25}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} alignItems={{ sm: 'center' }}>
          <Autocomplete
            sx={{ minWidth: 280, flex: 1 }}
            options={agents}
            value={chosen || null}
            onChange={(_event, value) => selectAgent(value)}
            getOptionLabel={item => agentKey(item)}
            isOptionEqualToValue={(left, right) => agentKey(left) === agentKey(right)}
            renderInput={params => <TextField {...params} label="Agent" size="small" />}
            noOptionsText="No Agents found in the accessible namespaces."
          />
          {chosen && (
            <Typography variant="body2" color="text.secondary">
              {chosen.metadata.namespace}/{chosen.metadata.name}
            </Typography>
          )}
        </Stack>
        {!loading && !agents.length && (
          <Alert severity="info">No Agents are available to chat with in this cluster.</Alert>
        )}
        {chosen && (
          <Box>
            <AgentChat
              key={agentKey(chosen)}
              item={chosen}
              permissions={permissions}
              client={runtimeClient(cluster, chosen)}
              fullPage
              initialSessionId={querySession || undefined}
              onSessionChange={sessionId => {
                history.replace(
                  chatPageHref(cluster, chosen.metadata.namespace, chosen.metadata.name, sessionId)
                );
              }}
            />
          </Box>
        )}
      </Stack>
    </SectionBox>
  );
}
