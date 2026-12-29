import http from 'node:http';
import { randomUUID } from 'node:crypto';

const port = Number(process.env.KAGENT_API_PORT || 18083);
const sessions = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Morning check',
    creator: `${Buffer.from('trusted-proxy:https://auth.example.com/realms/demo').toString(
      'base64url'
    )}.${Buffer.from('user@example.com').toString('base64url')}`,
    state: 'RUNTIME_STATE_READY',
    createdAt: '2026-12-29T08:00:00Z',
    updatedAt: '2026-12-29T08:00:00Z',
    agent: { ref: { namespace: 'kagent', name: 'assistant' } },
  },
  {
    id: '55555555-5555-4555-8555-555555555555',
    name: '',
    creator: 'admin@kagent.dev',
    state: 'RUNTIME_STATE_READY',
    createdAt: '2026-12-29T09:15:00Z',
    updatedAt: '2026-12-29T09:15:00Z',
    agent: { ref: { namespace: 'kagent', name: 'assistant' } },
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
};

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

function requireAuth(req, res) {
  const header = req.headers.authorization || '';
  const cookie = req.headers.cookie || '';
  const hasBearer = header.toLowerCase().startsWith('bearer ') && header.trim().length > 16;
  const hasCookie = /(?:^|;\s*)(?:headlamp|token|auth)/i.test(cookie);
  if (!hasBearer && !hasCookie && process.env.KAGENT_API_REQUIRE_AUTH !== '0') {
    json(res, 401, { error: 'Authorization Bearer token required' });
    return false;
  }
  if (hasBearer) req.authMode = 'bearer';
  else if (hasCookie) req.authMode = 'cookie';
  else req.authMode = 'anonymous-demo';
  return true;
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
        url: `/kagent-api/agents/${namespace}/${name}`,
        protocolBinding: 'JSONRPC',
        protocolVersion: '1.0',
      },
    ],
  };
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
  const source = contextId ? tasks[contextId] || [] : Object.values(tasks).flat();
  return {
    jsonrpc: '2.0',
    id: body.id,
    result: { tasks: source, nextPageToken: '', pageSize: 50, totalSize: source.length },
  };
}

async function streamChat(req, res, namespace, name) {
  const body = JSON.parse((await readBody(req)) || '{}');
  if (body?.method === 'ListTasks' || body?.method === 'tasks/list') {
    json(res, 200, listTasks(body));
    return;
  }
  const text = body?.params?.message?.parts?.[0]?.text || '';
  const contextId = body?.params?.message?.contextId || randomUUID();
  const taskId = randomUUID();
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
    result: { statusUpdate: { contextId, status: { state: 'TASK_STATE_SUBMITTED' } } },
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
              data: { id: 'call-lookup', name: 'lookup', args: { query: text } },
              metadata: { kagent_type: 'function_call' },
            },
          ],
        },
      },
    },
  });
  const reply = /code/i.test(text)
    ? `## Code sample for ${namespace}/${name}\n\nYou asked: **${text}**\n\n\`\`\`bash\nkubectl get agents.api.kagent.dev -n ${namespace} ${name} -o yaml\n\`\`\``
    : body?.params?.message?.contextId
    ? `## Follow-up for ${namespace}/${name}\n\nYou asked: **${text}**\n\n\`\`\`bash\nkubectl get agents.api.kagent.dev -n ${namespace} ${name} -o yaml\n\`\`\``
    : `## Summary for ${namespace}/${name}\n\nYou asked: **${text}**\n\n- Agent is Ready\n\n\`\`\`bash\nkubectl get agents.api.kagent.dev -n ${namespace} ${name}\n\`\`\``;
  for (const [index, token] of reply.split(/(\s+)/).entries()) {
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
    artifacts: [{ artifactId: 'reply', parts: [{ text: reply }] }],
  });
  res.write('data: [DONE]\n\n');
  res.end();
}

function connect(pathname, body) {
  const parts = pathname.split('/').filter(Boolean);
  const method = parts.at(-1);
  const service = parts.at(-2);
  if (service === 'kagent.api.v1.SessionService' && method === 'ListSessions') {
    return { sessions };
  }
  if (service === 'kagent.api.v1.SessionService' && method === 'GetSession') {
    return { session: sessions.find(item => item.id === body.sessionId) || sessions[0] };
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
    return { actorOnly: true };
  }
  if (service === 'kagent.runtime.v1.MemoryService' && method === 'List') {
    return {
      memories: [
        {
          id: 'mem-1',
          content: `Preference recorded for ${body.agentName || 'agent'}`,
          accessCount: 3,
        },
      ],
    };
  }
  if (service === 'kagent.api.v1.ScheduledRunService' && method === 'ListScheduledRuns') {
    return {
      scheduledRuns: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          agent: { namespace: 'kagent', name: 'assistant' },
          config: { name: 'Weekday summary', schedule: '0 9 * * 1-5', paused: false },
          nextExecutionTime: new Date(Date.now() + 3600_000).toISOString(),
        },
      ],
    };
  }
  if (service === 'kagent.api.v1.SandboxService' && method === 'ListSandboxes') {
    return {
      sandboxes: [{ id: '33333333-3333-4333-8333-333333333333', name: 'scratch', state: 'RUNTIME_STATE_READY' }],
    };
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

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  if (url.pathname === '/healthz') {
    json(res, 200, { ok: true });
    return;
  }
  if (!url.pathname.startsWith('/kagent-api')) {
    json(res, 404, { error: 'not found' });
    return;
  }
  if (!requireAuth(req, res)) return;

  const card = url.pathname.match(
    /^\/kagent-api\/agents\/([^/]+)\/([^/]+)\/\.well-known\/agent-card\.json$/
  );
  if (req.method === 'GET' && card) {
    json(res, 200, agentCard(decodeURIComponent(card[1]), decodeURIComponent(card[2])));
    return;
  }
  const rpc = url.pathname.match(/^\/kagent-api\/agents\/([^/]+)\/([^/]+)$/);
  if (req.method === 'POST' && rpc) {
    await streamChat(req, res, decodeURIComponent(rpc[1]), decodeURIComponent(rpc[2]));
    return;
  }
  if (req.method === 'POST' && url.pathname.startsWith('/kagent-api/api/')) {
    const body = JSON.parse((await readBody(req)) || '{}');
    if (url.searchParams.has('user_id') || url.searchParams.has('userId') || body.user_id || body.userId) {
      json(res, 403, { error: 'client-supplied user identity is not allowed' });
      return;
    }
    const result = connect(url.pathname.replace(/^\/kagent-api\/api\//, ''), body);
    if (result?.actorOnly) {
      json(res, 403, { error: 'TaskStoreService requires kagent actor credentials' });
      return;
    }
    if (!result) {
      json(res, 404, { error: 'unknown method' });
      return;
    }
    json(res, 200, result);
    return;
  }
  json(res, 404, { error: 'not found' });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`mock kagent API listening on ${port}`);
});
