import { request } from '@kinvolk/headlamp-plugin/lib/ApiProxy';
import {
  errorMessage,
  isTenantSystemNamespace,
  Manifest,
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
  return request(resourcePath(descriptor, namespace, name), {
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
  tenantSystem: string[];
  clusterWide: boolean;
  error?: string;
}> {
  try {
    const items = await listPath(cluster, '/api/v1/namespaces');
    const names = items.map(item => item.metadata.name).filter(Boolean);
    return {
      names,
      tenantSystem: items.filter(isTenantSystemNamespace).map(item => item.metadata.name),
      clusterWide: true,
    };
  } catch (error) {
    return {
      names: [],
      tenantSystem: [],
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
): Promise<{ namespaces: string[]; tenantSystem: string[]; notes: string[] }> {
  const notes: string[] = [];
  const listed = await listNamespaces(cluster);
  const settings = allowedNamespacesFromSettings(cluster);
  const seed = new Set<string>([...listed.names, ...settings, ...selected]);

  if (!listed.clusterWide) {
    notes.push(
      'Cluster-wide namespace listing is unavailable. Querying Headlamp’s namespace filter, allowed namespaces, and tenant-system namespaces individually.'
    );
    for (const name of selected) {
      try {
        const ns = await request(`/api/v1/namespaces/${encodeURIComponent(name)}`, {
          ...options,
          cluster,
        });
        if (isTenantSystemNamespace(ns)) listed.tenantSystem.push(name);
        seed.add(name);
      } catch {
        /* namespace may be inaccessible */
      }
    }
    try {
      const labeled = await listPath(
        cluster,
        `/api/v1/namespaces?labelSelector=${encodeURIComponent('buttah.io/tenant-system=true')}`
      );
      for (const item of labeled) {
        seed.add(item.metadata.name);
        listed.tenantSystem.push(item.metadata.name);
      }
    } catch {
      /* label listing can fail independently of per-namespace get */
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
    ? accessible.filter(name => selected.includes(name) || listed.tenantSystem.includes(name))
    : accessible;
  return {
    namespaces: [...new Set(namespaces)].sort(),
    tenantSystem: [...new Set(listed.tenantSystem)].sort(),
    notes,
  };
}

export async function listResources(
  cluster: string,
  descriptor: ResourceDescriptor,
  namespaces: string[],
  signal?: AbortSignal
): Promise<{ items: Manifest[]; errors: string[] }> {
  if (!descriptor.namespaced) {
    try {
      return { items: await listPath(cluster, resourcePath(descriptor), signal), errors: [] };
    } catch (error) {
      return { items: [], errors: [errorMessage(error)] };
    }
  }

  try {
    const items = await listPath(cluster, resourcePath(descriptor), signal);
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
        items.push(...(await listPath(cluster, resourcePath(descriptor, namespace), signal)));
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
  const namespace = descriptor.namespaced ? value.metadata.namespace : undefined;
  if (existing) {
    return request(resourcePath(descriptor, namespace, existing.metadata.name), {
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
  return request(resourcePath(descriptor, namespace), {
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
  return request(resourcePath(descriptor, item.metadata.namespace, item.metadata.name), {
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
  const verbs = ['get', 'list', 'create', 'update', 'patch', 'delete'] as const;
  const entries = await Promise.all(
    verbs.map(async verb => [
      verb,
      await allowed(cluster, {
        group: descriptor.group,
        resource: descriptor.plural,
        verb,
        namespace: descriptor.namespaced ? namespace : undefined,
        name,
      }),
    ])
  );
  return Object.fromEntries(entries) as Record<(typeof verbs)[number], boolean>;
}

export { resources };
