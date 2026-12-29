const HASH_RE = /^[a-f0-9]{32,}$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BASE64_RE = /^[A-Za-z0-9+/_-]+={0,2}$/;
const PRINCIPAL_RE = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/;

const STATE_PREFIXES = [
  'RUNTIME_STATE_',
  'TASK_STATE_',
  'CHECKPOINT_STATE_',
  'SESSION_STATE_',
  'SANDBOX_STATE_',
  'STATE_',
];

export type StatusTone = 'success' | 'warning' | 'error' | '';

export function humanizeEnum(value?: string | null) {
  if (!value) return '—';
  let text = value.trim();
  for (const prefix of STATE_PREFIXES) {
    if (text.toUpperCase().startsWith(prefix)) {
      text = text.slice(prefix.length);
      break;
    }
  }
  return text
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, letter => letter.toUpperCase());
}

export function runtimeStateLabel(value?: string | null) {
  if (!value) return 'Unknown';
  const upper = value.trim().toUpperCase();
  if (
    upper === 'TRUE' ||
    upper === 'READY' ||
    upper.endsWith('_READY') ||
    upper.endsWith('_COMPLETED')
  ) {
    return upper === 'TRUE' ? 'Ready' : humanizeEnum(value);
  }
  if (upper === 'FALSE') return 'Not ready';
  if (upper === 'UNKNOWN') return 'Unknown';
  return humanizeEnum(value);
}

export function statusTone(value?: string | null): StatusTone {
  if (!value) return '';
  const upper = value.trim().toUpperCase();
  if (
    upper === 'TRUE' ||
    upper === 'READY' ||
    upper.endsWith('_READY') ||
    upper.endsWith('_COMPLETED') ||
    upper === 'COMPLETED' ||
    upper === 'ACCEPTED' ||
    upper === 'RESOLVED'
  ) {
    return 'success';
  }
  if (
    upper === 'FALSE' ||
    upper.endsWith('_FAILED') ||
    upper.endsWith('_ERROR') ||
    upper === 'FAILED' ||
    upper === 'ERROR' ||
    upper === 'NOT READY'
  ) {
    return 'error';
  }
  if (
    upper.endsWith('_PENDING') ||
    upper.endsWith('_WORKING') ||
    upper.endsWith('_STARTING') ||
    upper === 'PENDING' ||
    upper === 'WORKING' ||
    upper === 'UNKNOWN'
  ) {
    return 'warning';
  }
  return '';
}

export function conditionLabel(status?: string | null) {
  if (status === 'True') return 'True';
  if (status === 'False') return 'False';
  if (status === 'Unknown') return 'Unknown';
  return status || 'Unknown';
}

export function readyDisplay(status?: string | null) {
  if (status === 'True') return 'Ready';
  if (status === 'False') return 'Not ready';
  if (!status || status === 'Unknown' || status === '—') return 'Unknown';
  if (/^[A-Z0-9]+(?:_[A-Z0-9]+)+$/.test(status)) return runtimeStateLabel(status);
  return status;
}

export function looksLikeHash(value?: string | null) {
  if (!value) return false;
  return HASH_RE.test(value) || UUID_RE.test(value);
}

export function shortenId(value?: string | null, size = 12) {
  if (!value) return '—';
  if (value.length <= size + 1) return value;
  return `${value.slice(0, size)}…`;
}

function decodeBase64(value: string) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  try {
    if (typeof atob === 'function') {
      const binary = atob(padded);
      const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
      return new TextDecoder().decode(bytes);
    }
  } catch {
    /* fall through to Buffer when available */
  }
  try {
    return Buffer.from(padded, 'base64').toString('utf8');
  } catch {
    return '';
  }
}

function printable(value: string) {
  return (
    Boolean(value) && /^[\t\n\r\x20-\x7e\u00a0-\uffff]+$/.test(value) && !value.includes('\uFFFD')
  );
}

function identityFromDecoded(decoded: string) {
  const parts = decoded
    .split(':')
    .map(part => part.trim())
    .filter(Boolean);
  const email = [...parts].reverse().find(part => EMAIL_RE.test(part) || part.includes('@'));
  if (email) return email;
  return decoded;
}

function decodePrincipal(raw: string) {
  const match = raw.match(PRINCIPAL_RE);
  if (!match) return null;
  const authority = decodeBase64(match[1]);
  const subject = decodeBase64(match[2]);
  if (!printable(authority) || !printable(subject)) return null;
  return { authority, subject };
}

export function decodeCreator(value?: string | null) {
  if (!value) {
    return { display: '—', detail: '', decoded: false };
  }
  const raw = value.trim();
  if (EMAIL_RE.test(raw)) {
    return { display: raw, detail: raw, decoded: false };
  }
  const principal = decodePrincipal(raw);
  if (principal) {
    return {
      display: principal.subject,
      detail: `${principal.authority} · ${principal.subject}`,
      decoded: true,
    };
  }
  if (raw.includes('@') || raw.includes('/')) {
    return { display: raw, detail: raw, decoded: false };
  }
  if (raw.length >= 16 && BASE64_RE.test(raw) && raw.length % 4 !== 1) {
    const decoded = decodeBase64(raw);
    if (printable(decoded) && decoded !== raw) {
      return { display: identityFromDecoded(decoded), detail: decoded, decoded: true };
    }
  }
  if (looksLikeHash(raw) || raw.length > 24) {
    return { display: shortenId(raw, 16), detail: raw, decoded: false };
  }
  return { display: raw, detail: raw, decoded: false };
}

export function yamlForDisplay(value: unknown) {
  if (!value || typeof value !== 'object') return value;
  const clone = JSON.parse(JSON.stringify(value)) as {
    metadata?: { managedFields?: unknown };
  };
  if (clone.metadata) delete clone.metadata.managedFields;
  return clone;
}
