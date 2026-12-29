import http from 'node:http';
import { randomUUID } from 'node:crypto';

const port = Number(process.env.PORT || 8083);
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

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function agentCard(namespace, name) {
  return {
    name,
    description: `Mock kagent 1.0.3 agent card for ${namespace}/${name}`,
    version: '1.0.3',
    capabilities: { streaming: true, pushNotifications: true },
    skills: [
      { id: 'inspect', name: 'Inspect cluster', description: 'Summarize namespaced resources' },
    ],
    defaultInputModes: ['text'],
    defaultOutputModes: ['text'],
    supportedInterfaces: [
      {
        url: `http://kagent-controller.kagent.svc:8083/agents/${namespace}/${name}`,
        protocolBinding: 'JSONRPC',
        protocolVersion: '1.0',
      },
    ],
  };
}

function replyFor(text, namespace, name, followUp) {
  if (followUp) {
    return `## Follow-up for ${namespace}/${name}\n\nYou asked: **${text}**\n\n- Session continued`;
  }
  return `## Summary for ${namespace}/${name}\n\nYou asked: **${text}**\n\n- Agent is Ready\n- Streaming is enabled`;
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

async function handleA2A(req, res, namespace, name) {
  const body = JSON.parse((await readBody(req)) || '{}');
  if (body?.method === 'ListTasks' || body?.method === 'tasks/list') {
    const contextId = body?.params?.contextId || body?.params?.context_id || '';
    const source = contextId ? tasks[contextId] || [] : Object.values(tasks).flat();
    json(res, 200, {
      jsonrpc: '2.0',
      id: body.id,
      result: { tasks: source, nextPageToken: '', pageSize: 50, totalSize: source.length },
    });
    return;
  }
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
  const send = payload => res.write(`data: ${JSON.stringify(payload)}\n\n`);
  send({
    jsonrpc: '2.0',
    result: { task: { id: taskId, contextId, status: { state: 'TASK_STATE_SUBMITTED' } } },
  });
  send({
    jsonrpc: '2.0',
    result: { statusUpdate: { contextId, status: { state: 'TASK_STATE_WORKING' } } },
  });
  for (const [index, token] of reply.split(/(\s+)/).entries()) {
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
  }
  send({
    jsonrpc: '2.0',
    result: { statusUpdate: { contextId, status: { state: 'TASK_STATE_COMPLETED' } } },
  });
  const current = sessions.find(item => item.id === contextId);
  if (current) current.updatedAt = new Date().toISOString();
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
    artifacts: [{ artifactId: 'reply', parts: [{ text: reply }] }],
  });
  res.write('data: [DONE]\n\n');
  res.end();
}

function sessionAgent(session) {
  return session.agent?.ref || session.agent || {};
}

function connect(pathname, body) {
  const parts = pathname.split('/').filter(Boolean);
  const method = parts.at(-1);
  const service = parts.at(-2);
  if (service === 'kagent.api.v1.SessionService' && method === 'ListSessions') {
    const namespace = body?.agent?.namespace;
    const name = body?.agent?.name;
    const listed =
      namespace && name
        ? sessions.filter(item => {
            const agent = sessionAgent(item);
            return agent.namespace === namespace && agent.name === name;
          })
        : sessions;
    return { sessions: listed };
  }
  if (service === 'kagent.api.v1.SessionService' && method === 'GetSession') {
    const sessionId = body.sessionId || body.session_id;
    return { session: sessions.find(item => item.id === sessionId) || sessions[0] };
  }
  if (service === 'kagent.api.v1.SessionService' && method === 'UpdateSessionName') {
    const sessionId = body.sessionId || body.session_id;
    const session = sessions.find(item => item.id === sessionId);
    if (!session) return undefined;
    session.name = typeof body.name === 'string' ? body.name : '';
    session.updatedAt = new Date().toISOString();
    return { session };
  }
  if (service === 'kagent.runtime.v1.TaskStoreService') {
    return undefined;
  }
  if (service === 'kagent.runtime.v1.MemoryService' && method === 'List') {
    return { memories: [{ id: 'mem-1', content: 'Preference recorded', accessCount: 3 }] };
  }
  if (service === 'kagent.api.v1.ScheduledRunService' && method === 'ListScheduledRuns') {
    return {
      scheduledRuns: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          agent: { namespace: 'kagent', name: 'assistant' },
          config: { name: 'Weekday summary', schedule: '0 9 * * 1-5', paused: false },
        },
      ],
    };
  }
  if (service === 'kagent.api.v1.SandboxService' && method === 'ListSandboxes') {
    return { sandboxes: [{ id: '33333333-3333-4333-8333-333333333333', name: 'scratch', state: 'RUNTIME_STATE_READY' }] };
  }
  if (service === 'kagent.api.v1.CheckpointService' && method === 'ListCheckpoints') {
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

http
  .createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/healthz' || url.pathname === '/readyz') {
      json(res, 200, { ok: true });
      return;
    }
    const card = url.pathname.match(/^\/agents\/([^/]+)\/([^/]+)\/\.well-known\/agent-card\.json$/);
    if (req.method === 'GET' && card) {
      json(res, 200, agentCard(decodeURIComponent(card[1]), decodeURIComponent(card[2])));
      return;
    }
    const rpc = url.pathname.match(/^\/agents\/([^/]+)\/([^/]+)$/);
    if (req.method === 'POST' && rpc) {
      await handleA2A(req, res, decodeURIComponent(rpc[1]), decodeURIComponent(rpc[2]));
      return;
    }
    if (req.method === 'POST' && url.pathname.startsWith('/kagent.')) {
      const body = JSON.parse((await readBody(req)) || '{}');
      if (url.pathname.includes('TaskStoreService')) {
        json(res, 403, { code: 'permission_denied', message: 'actor credentials required' });
        return;
      }
      const result = connect(url.pathname, body);
      if (!result) {
        json(res, 404, { error: 'unknown method' });
        return;
      }
      json(res, 200, result);
      return;
    }
    json(res, 404, { error: 'not found' });
  })
  .listen(port, '0.0.0.0', () => {
    console.log(`mock kagent 1.0.3 controller listening on ${port}`);
  });
