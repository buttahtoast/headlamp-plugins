import fs from 'node:fs';
import https from 'node:https';
import { randomUUID } from 'node:crypto';

const port = Number(process.env.PORT || 8443);
const sessions = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Morning check',
    creator: 'admin@kagent.dev',
    state: 'RUNTIME_STATE_READY',
    contextId: '11111111-1111-4111-8111-111111111111',
    createdAt: '2026-12-29T08:00:00Z',
    updatedAt: '2026-12-29T08:00:00Z',
    agent: { ref: { namespace: 'kagent', name: 'assistant' } },
  },
  {
    id: '01a2c149-19ef-75f5-b546-ee36cd58375d',
    name: 'Afternoon review',
    creator: `${Buffer.from('trusted-proxy:https://auth.example.com/realms/demo').toString(
      'base64url'
    )}.${Buffer.from('user@example.com').toString('base64url')}`,
    state: 'RUNTIME_STATE_READY',
    contextId: '01a2c149-19ef-75f5-b546-ee36cd58375d',
    createdAt: '2026-12-29T09:00:00Z',
    updatedAt: '2026-12-29T09:00:00Z',
    agent: { ref: { namespace: 'kagent', name: 'assistant' } },
  },
  {
    id: '55555555-5555-4555-8555-555555555555',
    name: '',
    creator: 'admin@kagent.dev',
    state: 'RUNTIME_STATE_READY',
    contextId: '55555555-5555-4555-8555-555555555555',
    createdAt: '2026-12-29T09:15:00Z',
    updatedAt: '2026-12-29T09:15:00Z',
    agent: { ref: { namespace: 'kagent', name: 'assistant' } },
  },
  {
    id: '66666666-6666-4666-8666-666666666666',
    name: 'Tenant standup',
    creator: 'admin@kagent.dev',
    state: 'RUNTIME_STATE_READY',
    contextId: '66666666-6666-4666-8666-666666666666',
    createdAt: '2026-12-29T07:30:00Z',
    updatedAt: '2026-12-29T07:30:00Z',
    agent: { ref: { namespace: 'team-a', name: 'tenant-assistant' } },
  },
];
const tasks = {
  '11111111-1111-4111-8111-111111111111': [
    {
      id: 'task-1',
      contextId: '11111111-1111-4111-8111-111111111111',
      status: { state: 'TASK_STATE_COMPLETED', timestamp: '2026-12-29T08:00:00Z' },
      history: [
        {
          messageId: 'msg-user-1',
          role: 'ROLE_USER',
          parts: [{ text: 'Summarize this agent' }],
        },
      ],
      artifacts: [
        {
          artifactId: 'reply',
          parts: [{ text: 'The assistant Agent is Ready and streaming is enabled.' }],
        },
      ],
    },
  ],
  '01a2c149-19ef-75f5-b546-ee36cd58375d': [
    {
      id: 'task-afternoon-1',
      contextId: '01a2c149-19ef-75f5-b546-ee36cd58375d',
      status: { state: 'TASK_STATE_COMPLETED', timestamp: '2026-12-29T09:00:00Z' },
      history: [
        {
          messageId: 'msg-user-afternoon',
          role: 'ROLE_USER',
          parts: [{ text: 'Explain status' }],
        },
      ],
      artifacts: [
        {
          artifactId: 'reply',
          parts: [{ text: 'Afternoon review: conditions report Ready.' }],
        },
      ],
    },
  ],
  '55555555-5555-4555-8555-555555555555': [
    {
      id: 'task-unnamed-1',
      contextId: '55555555-5555-4555-8555-555555555555',
      status: { state: 'TASK_STATE_COMPLETED', timestamp: '2026-12-29T09:15:00Z' },
      history: [
        {
          messageId: 'msg-user-unnamed',
          role: 'ROLE_USER',
          parts: [{ text: 'List pods in this namespace' }],
        },
      ],
      artifacts: [
        {
          artifactId: 'reply',
          parts: [{ text: 'The kagent namespace currently has the assistant Agent.' }],
        },
      ],
    },
  ],
  '66666666-6666-4666-8666-666666666666': [
    {
      id: 'task-tenant-1',
      contextId: '66666666-6666-4666-8666-666666666666',
      status: { state: 'TASK_STATE_COMPLETED', timestamp: '2026-12-29T07:30:00Z' },
      history: [
        {
          messageId: 'msg-user-tenant',
          role: 'ROLE_USER',
          parts: [{ text: 'What can this tenant agent do?' }],
        },
      ],
      artifacts: [
        {
          artifactId: 'reply',
          parts: [{ text: 'The tenant assistant can help with team-a resources.' }],
        },
      ],
    },
  ],
};

const resources = [
  { name: 'agents/card', namespaced: true, kind: 'AgentCard', verbs: ['get'] },
  { name: 'agents/chat', namespaced: true, kind: 'AgentChat', verbs: ['create'] },
  { name: 'agents/sessions', namespaced: true, kind: 'AgentSession', verbs: ['create'] },
  { name: 'agents/tasks', namespaced: true, kind: 'AgentTask', verbs: ['create'] },
  { name: 'agents/memories', namespaced: true, kind: 'AgentMemory', verbs: ['create'] },
  { name: 'agents/scheduledruns', namespaced: true, kind: 'AgentScheduledRun', verbs: ['create'] },
  { name: 'agents/sandboxes', namespaced: true, kind: 'AgentSandbox', verbs: ['create'] },
  { name: 'agents/checkpoints', namespaced: true, kind: 'AgentCheckpoint', verbs: ['create'] },
];

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function containsUserId(value) {
  if (Array.isArray(value)) return value.some(containsUserId);
  if (!value || typeof value !== 'object') return false;
  for (const [key, nested] of Object.entries(value)) {
    if (key === 'user_id' || key === 'userId') return true;
    if (containsUserId(nested)) return true;
  }
  return false;
}

function rejectClientIdentity(url, body, res) {
  if (url.searchParams.has('user_id') || url.searchParams.has('userId') || containsUserId(body)) {
    json(res, 403, {
      kind: 'Status',
      apiVersion: 'v1',
      status: 'Failure',
      message: 'client-supplied user identity is not allowed',
      reason: 'Forbidden',
      code: 403,
    });
    return true;
  }
  return false;
}

function agentCard(namespace, name) {
  return {
    name,
    description: `Mock agent card for ${namespace}/${name}`,
    version: '1.0.3',
    capabilities: {
      streaming: true,
      pushNotifications: true,
      extensions: [{ uri: 'https://kagent.dev/extensions/usage/v1', description: 'Token usage' }],
    },
    skills: [
      { id: 'inspect', name: 'Inspect cluster', description: 'Summarize namespaced resources' },
      { id: 'explain', name: 'Explain status', description: 'Explain Agent conditions' },
    ],
    defaultInputModes: ['text'],
    defaultOutputModes: ['text'],
    supportedInterfaces: [
      {
        url: `/apis/subresources.kagent.dev/v1alpha3/namespaces/${namespace}/agents/${name}/chat`,
        protocolBinding: 'JSONRPC',
        protocolVersion: '1.0',
      },
    ],
  };
}

function replyFor(text, namespace, name, followUp) {
  if (/code/i.test(text)) {
    return [
      `## Code sample for ${namespace}/${name}`,
      '',
      `You asked: **${text}**`,
      '',
      'Use this command to inspect the Agent:',
      '',
      '```bash',
      `kubectl get agents.api.kagent.dev -n ${namespace} ${name} -o yaml`,
      '```',
      '',
      '- Conditions report Ready',
      '- Chat uses `SendStreamingMessage`',
    ].join('\n');
  }
  if (followUp) {
    return [
      `## Follow-up for ${namespace}/${name}`,
      '',
      `You asked: **${text}**`,
      '',
      'Use this command to inspect the Agent:',
      '',
      '```bash',
      `kubectl get agents.api.kagent.dev -n ${namespace} ${name} -o yaml`,
      '```',
      '',
      '- Conditions report Ready',
      '- Chat uses `SendStreamingMessage`',
    ].join('\n');
  }
  return [
    `## Summary for ${namespace}/${name}`,
    '',
    `You asked: **${text}**`,
    '',
    '- Agent is Ready',
    '- Streaming is enabled',
    '',
    'Example:',
    '```bash',
    `kubectl get agents.api.kagent.dev -n ${namespace} ${name}`,
    '```',
  ].join('\n');
}

function ensureSession(contextId, namespace, name) {
  if (!sessions.some(item => item.id === contextId)) {
    sessions.unshift({
      id: contextId,
      name: '',
      creator: 'admin@kagent.dev',
      state: 'RUNTIME_STATE_READY',
      contextId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      agent: { ref: { namespace, name } },
    });
  }
  if (!tasks[contextId]) tasks[contextId] = [];
}

function rememberTask(contextId, task) {
  const list = tasks[contextId] || [];
  const index = list.findIndex(item => item.id === task.id);
  if (index >= 0) list[index] = task;
  else list.push(task);
  tasks[contextId] = list;
}

function listTasks(body) {
  const contextId = body?.params?.contextId || body?.params?.context_id || '';
  const includeArtifacts = body?.params?.includeArtifacts !== false;
  const source = contextId ? tasks[contextId] || [] : Object.values(tasks).flat();
  return {
    jsonrpc: '2.0',
    id: body.id,
    result: {
      tasks: source.map(task => ({
        ...task,
        artifacts: includeArtifacts ? task.artifacts : [],
      })),
      nextPageToken: '',
      pageSize: 50,
      totalSize: source.length,
    },
  };
}

async function streamChat(req, res, namespace, name, body) {
  const text = body?.params?.message?.parts?.[0]?.text || '';
  const followUp = Boolean(body?.params?.message?.contextId);
  const contextId = body?.params?.message?.contextId || randomUUID();
  const taskId = randomUUID();
  const reply = replyFor(text, namespace, name, followUp);
  ensureSession(contextId, namespace, name);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  const send = payload => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };
  send({
    jsonrpc: '2.0',
    result: {
      task: {
        id: taskId,
        contextId,
        status: { state: 'TASK_STATE_SUBMITTED' },
      },
    },
  });
  await new Promise(resolve => setTimeout(resolve, 150));
  send({
    jsonrpc: '2.0',
    result: { statusUpdate: { contextId, status: { state: 'TASK_STATE_WORKING' } } },
  });
  send({
    jsonrpc: '2.0',
    result: {
      artifactUpdate: {
        contextId,
        artifact: {
          artifactId: 'tool-lookup',
          parts: [
            {
              data: {
                id: 'call-lookup',
                name: 'lookup',
                args: { query: text, namespace, agent: name },
              },
              metadata: { kagent_type: 'function_call' },
            },
          ],
        },
      },
    },
  });
  await new Promise(resolve => setTimeout(resolve, 120));
  send({
    jsonrpc: '2.0',
    result: {
      artifactUpdate: {
        contextId,
        artifact: {
          artifactId: 'tool-lookup',
          parts: [
            {
              data: {
                id: 'call-lookup',
                name: 'lookup',
                response: { matches: 2, summary: 'assistant is Ready' },
              },
              metadata: { kagent_type: 'function_response' },
            },
          ],
        },
      },
    },
  });
  const tokens = reply.split(/(\s+)/);
  for (const [index, token] of tokens.entries()) {
    if (req.aborted) return;
    send({
      jsonrpc: '2.0',
      result: {
        artifactUpdate: {
          contextId,
          append: index > 0,
          artifact: { artifactId: 'reply', parts: [{ text: token }] },
        },
      },
    });
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  send({
    jsonrpc: '2.0',
    result: { statusUpdate: { contextId, status: { state: 'TASK_STATE_COMPLETED' } } },
  });
  rememberTask(contextId, {
    id: taskId,
    contextId,
    status: { state: 'TASK_STATE_COMPLETED', timestamp: new Date().toISOString() },
    history: [
      {
        messageId: body?.params?.message?.messageId || randomUUID(),
        role: 'ROLE_USER',
        parts: [{ text }],
      },
    ],
    artifacts: [
      {
        artifactId: 'tool-lookup',
        parts: [
          {
            data: {
              id: 'call-lookup',
              name: 'lookup',
              response: { matches: 2, summary: 'assistant is Ready' },
            },
            metadata: { kagent_type: 'function_response' },
          },
        ],
      },
      { artifactId: 'reply', parts: [{ text: reply }] },
    ],
  });
  res.write('data: [DONE]\n\n');
  res.end();
}

async function handleChat(req, res, namespace, name) {
  const body = JSON.parse((await readBody(req)) || '{}');
  const url = new URL(req.url || '/', 'https://127.0.0.1');
  if (rejectClientIdentity(url, body, res)) return;
  if (body?.method === 'ListTasks' || body?.method === 'tasks/list') {
    json(res, 200, listTasks(body));
    return;
  }
  await streamChat(req, res, namespace, name, body);
}

function connect(subresource, method, body, namespace, name) {
  if (subresource === 'sessions' && method === 'ListSessions') {
    return {
      sessions: sessions
        .filter(item => {
          const agent = item.agent?.ref || item.agent || {};
          return agent.namespace === namespace && agent.name === name;
        })
        .map(item => ({
          ...item,
          agent: { ref: { namespace, name } },
        })),
    };
  }
  if (subresource === 'sessions' && method === 'GetSession') {
    const sessionId = body.sessionId || body.session_id;
    return { session: sessions.find(item => item.id === sessionId) || sessions[0] };
  }
  if (subresource === 'sessions' && method === 'UpdateSessionName') {
    const sessionId = body.sessionId || body.session_id;
    const session = sessions.find(item => item.id === sessionId);
    if (!session) return undefined;
    session.name = typeof body.name === 'string' ? body.name : '';
    session.updatedAt = new Date().toISOString();
    return { session };
  }
  if (subresource === 'tasks') {
    return {
      actorOnly: true,
      message: `${method} requires kagent actor credentials, which this API does not forward`,
    };
  }
  if (subresource === 'memories' && method === 'List') {
    return {
      memories: [
        {
          id: 'mem-1',
          content: `Preference recorded for ${namespace}/${name}`,
          accessCount: 3,
        },
      ],
    };
  }
  if (subresource === 'scheduledruns' && method === 'ListScheduledRuns') {
    return {
      scheduledRuns: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          agent: { namespace, name },
          config: { name: 'Weekday summary', schedule: '0 9 * * 1-5', paused: false },
          nextExecutionTime: new Date(Date.now() + 3600_000).toISOString(),
        },
      ],
    };
  }
  if (subresource === 'sandboxes' && method === 'ListSandboxes') {
    return {
      sandboxes: [
        {
          id: '33333333-3333-4333-8333-333333333333',
          name: 'scratch',
          state: 'RUNTIME_STATE_READY',
        },
      ],
    };
  }
  if (subresource === 'checkpoints' && method === 'ListCheckpoints') {
    return {
      checkpoints: [
        {
          id: '44444444-4444-4444-8444-444444444444',
          sessionId: body.sessionId || sessions[0].id,
          name: 'After first reply',
          state: 'CHECKPOINT_STATE_READY',
        },
      ],
    };
  }
  return undefined;
}

const tls = {
  key: fs.readFileSync(process.env.TLS_KEY || '/tls/tls.key'),
  cert: fs.readFileSync(process.env.TLS_CERT || '/tls/tls.crt'),
};

const server = https.createServer(tls, async (req, res) => {
  const url = new URL(req.url || '/', 'https://127.0.0.1');
  if (url.pathname === '/healthz' || url.pathname === '/readyz') {
    json(res, 200, { ok: true });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/apis') {
    json(res, 200, {
      kind: 'APIGroupList',
      apiVersion: 'v1',
      groups: [
        {
          name: 'subresources.kagent.dev',
          versions: [{ groupVersion: 'subresources.kagent.dev/v1alpha3', version: 'v1alpha3' }],
          preferredVersion: {
            groupVersion: 'subresources.kagent.dev/v1alpha3',
            version: 'v1alpha3',
          },
        },
      ],
    });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/apis/subresources.kagent.dev/v1alpha3') {
    json(res, 200, {
      kind: 'APIResourceList',
      apiVersion: 'v1',
      groupVersion: 'subresources.kagent.dev/v1alpha3',
      resources: resources.map(item => ({ singularName: '', ...item })),
    });
    return;
  }

  const match = url.pathname.match(
    /^\/apis\/subresources\.kagent\.dev\/v1alpha3\/namespaces\/([^/]+)\/agents\/([^/]+)\/(card|chat|sessions|tasks|memories|scheduledruns|sandboxes|checkpoints)$/
  );
  if (!match) {
    json(res, 404, { kind: 'Status', status: 'Failure', message: 'not found', code: 404 });
    return;
  }
  const namespace = decodeURIComponent(match[1]);
  const name = decodeURIComponent(match[2]);
  const subresource = match[3];

  if (req.method === 'GET' && subresource === 'card') {
    if (rejectClientIdentity(url, {}, res)) return;
    json(res, 200, agentCard(namespace, name));
    return;
  }
  if (req.method === 'POST' && subresource === 'chat') {
    await handleChat(req, res, namespace, name);
    return;
  }
  if (req.method === 'POST') {
    const body = JSON.parse((await readBody(req)) || '{}');
    if (rejectClientIdentity(url, body, res)) return;
    const method = url.searchParams.get('method');
    if (!method) {
      json(res, 400, { error: 'method query parameter is required' });
      return;
    }
    const result = connect(subresource, method, body, namespace, name);
    if (result?.actorOnly) {
      json(res, 403, {
        kind: 'Status',
        apiVersion: 'v1',
        status: 'Failure',
        message: result.message,
        reason: 'Forbidden',
        code: 403,
      });
      return;
    }
    if (!result) {
      json(res, 404, { error: 'unknown method' });
      return;
    }
    json(res, 200, result);
    return;
  }
  json(res, 405, { error: 'method not allowed' });
});

server.listen(port, '0.0.0.0', () => {
  console.log(`mock subresources API listening on ${port}`);
});
