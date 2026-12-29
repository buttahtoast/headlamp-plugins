import { vi } from 'vitest';

vi.mock('@kinvolk/headlamp-plugin/lib', () => ({
  Utils: {
    getClusterPrefixedPath(path?: string | null) {
      const baseClusterPath = '/c/:cluster';
      if (!path) return baseClusterPath;
      return `${baseClusterPath}${path[0] === '/' ? '' : '/'}${path}`;
    },
  },
}));

const store = new Map<string, string>();

const localStorageMock: Storage = {
  get length() {
    return store.size;
  },
  clear() {
    store.clear();
  },
  getItem(key: string) {
    return store.has(key) ? store.get(key)! : null;
  },
  key(index: number) {
    return [...store.keys()][index] ?? null;
  },
  removeItem(key: string) {
    store.delete(key);
  },
  setItem(key: string, value: string) {
    store.set(key, String(value));
  },
};

Object.defineProperty(globalThis, 'localStorage', {
  value: localStorageMock,
  configurable: true,
});

const sessionStore = new Map<string, string>();

const sessionStorageMock: Storage = {
  get length() {
    return sessionStore.size;
  },
  clear() {
    sessionStore.clear();
  },
  getItem(key: string) {
    return sessionStore.has(key) ? sessionStore.get(key)! : null;
  },
  key(index: number) {
    return [...sessionStore.keys()][index] ?? null;
  },
  removeItem(key: string) {
    sessionStore.delete(key);
  },
  setItem(key: string, value: string) {
    sessionStore.set(key, String(value));
  },
};

Object.defineProperty(globalThis, 'sessionStorage', {
  value: sessionStorageMock,
  configurable: true,
});
