import { request } from '@kinvolk/headlamp-plugin/lib/ApiProxy';
import {
  errorMessage,
  Manifest,
  memoryApiCandidates,
  ResourceDescriptor,
  resourcePath,
  resources,
} from './model';

const options = { timeout: 20000, autoLogoutOnAuthError: false as const };

export interface AccessCheck {
  group: string;
  resource: string;
  verb: string;
  namespace?: string;
  name?: string;
}

export async function listPath(
  cluster: string,
  path: string,
  signal?: AbortSignal
): Promise<Manifest[]> {
  const items: Manifest[] = [];
  let next = '';
  const seen = new Set<string>();
  do {
    if (signal?.aborted) throw new Error('Request cancelled.');
    const page = await request(
      `${path}${path.includes('?') ? '&' : '?'}limit=500${
        next ? `&continue=${encodeURIComponent(next)}` : ''
      }`,
      { ...options, cluster, signal }
    );
    if (!Array.isArray(page.items))
      throw new Error('Kubernetes returned an invalid resource list.');
    items.push(...page.items);
    next = page.metadata?.continue || '';
    if (next && seen.has(next)) throw new Error('Kubernetes returned a repeated pagination token.');
    seen.add(next);
  } while (next);
  return items;
}

export async function getObject(
  cluster: string,
  descriptor: ResourceDescriptor,
  name: string,
  namespace?: string
) {
  const resolved =
    descriptor.id === 'memories' ? await discoverMemoryDescriptor(cluster) : descriptor;
  return request(resourcePath(resolved, namespace, name), {
    ...options,
    cluster,
  }) as Promise<Manifest>;
}

export async function allowed(cluster: string, check: AccessCheck) {
  try {
    const response = await request('/apis/authorization.k8s.io/v1/selfsubjectaccessreviews', {
      cluster,
      method: 'POST',
      autoLogoutOnAuthError: false,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiVersion: 'authorization.k8s.io/v1',
        kind: 'SelfSubjectAccessReview',
        spec: {
          resourceAttributes: {
            group: check.group,
            resource: check.resource,
            verb: check.verb,
            namespace: check.namespace,
            name: check.name,
          },
        },
      }),
    });
    return response.status?.allowed === true;
  } catch {
    return false;
  }
}

export async function listNamespaces(cluster: string): Promise<{
  names: string[];
  clusterWide: boolean;
  error?: string;
}> {
  try {
    const items = await listPath(cluster, '/api/v1/namespaces');
    return {
      names: items.map(item => item.metadata.name).filter(Boolean),
      clusterWide: true,
    };
  } catch (error) {
    return {
      names: [],
      clusterWide: false,
      error: errorMessage(error),
    };
  }
}

function allowedNamespacesFromSettings(cluster: string): string[] {
  try {
    const value = JSON.parse(
      localStorage.getItem(`cluster_settings.${cluster}`) || '{}'
    ).allowedNamespaces;
    return Array.isArray(value) ? value.filter(item => typeof item === 'string' && item) : [];
  } catch {
    return [];
  }
}

export async function discoverAccessibleNamespaces(
  cluster: string,
  selected: string[]
): Promise<{ namespaces: string[]; notes: string[] }> {
  const notes: string[] = [];
  const listed = await listNamespaces(cluster);
  const settings = allowedNamespacesFromSettings(cluster);
  const seed = new Set<string>([...listed.names, ...settings, ...selected]);

  if (!listed.clusterWide) {
    notes.push(
      'Cluster-wide namespace listing is unavailable. Querying Headlamp’s namespace filter and other namespaces this user can access.'
    );
    for (const name of [...selected, ...settings]) {
      try {
        await request(`/api/v1/namespaces/${encodeURIComponent(name)}`, {
          ...options,
          cluster,
        });
        seed.add(name);
      } catch {
        /* namespace may be inaccessible */
      }
    }
  }

  const accessible: string[] = [];
  for (const name of [...seed].sort()) {
    if (
      listed.clusterWide ||
      selected.includes(name) ||
      settings.includes(name) ||
      listed.names.includes(name)
    ) {
      accessible.push(name);
      continue;
    }
    try {
      await request(`/api/v1/namespaces/${encodeURIComponent(name)}`, { ...options, cluster });
      accessible.push(name);
    } catch {
      /* skip inaccessible names */
    }
  }

  const namespaces = selected.length
    ? accessible.filter(name => selected.includes(name))
    : accessible;
  return {
    namespaces: [...new Set(namespaces)].sort(),
    notes,
  };
}

export async function discoverMemoryDescriptor(cluster: string): Promise<ResourceDescriptor> {
  for (const candidate of memoryApiCandidates) {
    try {
      const api = await request(`/apis/${candidate.group}/${candidate.version}`, {
        ...options,
        cluster,
      });
      if (api.resources?.some((item: { name?: string }) => item.name === 'memories')) {
        return { ...resources.memories, group: candidate.group, version: candidate.version };
      }
    } catch {
      /* try the next served version */
    }
  }
  return resources.memories;
}

export async function listResources(
  cluster: string,
  descriptor: ResourceDescriptor,
  namespaces: string[],
  signal?: AbortSignal
): Promise<{ items: Manifest[]; errors: string[] }> {
  const resolved =
    descriptor.id === 'memories' ? await discoverMemoryDescriptor(cluster) : descriptor;

  if (!resolved.namespaced) {
    try {
      return { items: await listPath(cluster, resourcePath(resolved), signal), errors: [] };
    } catch (error) {
      return { items: [], errors: [errorMessage(error)] };
    }
  }

  try {
    const items = await listPath(cluster, resourcePath(resolved), signal);
    const filtered = namespaces.length
      ? items.filter(item => namespaces.includes(item.metadata.namespace || ''))
      : items;
    return { items: filtered, errors: [] };
  } catch (clusterError) {
    if (!namespaces.length) {
      return { items: [], errors: [errorMessage(clusterError)] };
    }
    const items: Manifest[] = [];
    const errors: string[] = [];
    for (const namespace of namespaces) {
      try {
        items.push(...(await listPath(cluster, resourcePath(resolved, namespace), signal)));
      } catch (error) {
        errors.push(`${namespace}: ${errorMessage(error)}`);
      }
    }
    return { items, errors };
  }
}

export async function saveResource(
  cluster: string,
  descriptor: ResourceDescriptor,
  value: Manifest,
  existing?: Manifest
) {
  const resolved =
    descriptor.id === 'memories' ? await discoverMemoryDescriptor(cluster) : descriptor;
  const namespace = resolved.namespaced ? value.metadata.namespace : undefined;
  if (existing) {
    return request(resourcePath(resolved, namespace, existing.metadata.name), {
      cluster,
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...value,
        metadata: {
          ...value.metadata,
          resourceVersion: existing.metadata.resourceVersion,
          uid: existing.metadata.uid,
        },
      }),
    });
  }
  return request(resourcePath(resolved, namespace), {
    cluster,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  });
}

export async function deleteResource(
  cluster: string,
  descriptor: ResourceDescriptor,
  item: Manifest
) {
  const resolved =
    descriptor.id === 'memories' ? await discoverMemoryDescriptor(cluster) : descriptor;
  return request(resourcePath(resolved, item.metadata.namespace, item.metadata.name), {
    cluster,
    method: 'DELETE',
  });
}

export async function resourcePermissions(
  cluster: string,
  descriptor: ResourceDescriptor,
  namespace?: string,
  name?: string
) {
  const resolved =
    descriptor.id === 'memories' ? await discoverMemoryDescriptor(cluster) : descriptor;
  const verbs = ['get', 'list', 'create', 'update', 'patch', 'delete'] as const;
  const entries = await Promise.all(
    verbs.map(async verb => [
      verb,
      await allowed(cluster, {
        group: resolved.group,
        resource: resolved.plural,
        verb,
        namespace: resolved.namespaced ? namespace : undefined,
        name,
      }),
    ])
  );
  return Object.fromEntries(entries) as Record<(typeof verbs)[number], boolean>;
}

export { resources };
