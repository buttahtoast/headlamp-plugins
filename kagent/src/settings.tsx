import { ConfigStore, PluginSettingsDetailsProps } from '@kinvolk/headlamp-plugin/lib';
import { Stack, TextField, Typography } from '@mui/material';
import { DEFAULT_PROXY_BASE, normalizeProxyBase, PLUGIN_NAME } from './model';

export interface KagentSettings {
  proxyBasePath: string;
}

export const settingsStore = new ConfigStore<KagentSettings>(PLUGIN_NAME);

export function currentProxyBase() {
  try {
    return normalizeProxyBase(settingsStore.get()?.proxyBasePath);
  } catch {
    return DEFAULT_PROXY_BASE;
  }
}

export function KagentSettingsForm({ data, onDataChange }: PluginSettingsDetailsProps) {
  const value = data?.proxyBasePath ?? DEFAULT_PROXY_BASE;
  return (
    <Stack spacing={2} sx={{ maxWidth: 640 }}>
      <Typography variant="body2" color="text.secondary">
        Same-origin path that reverse-proxies kagent A2A and Connect APIs on the Headlamp host. The
        default is {DEFAULT_PROXY_BASE}. Cross-origin URLs are rejected so the browser never needs
        CORS for agent chat.
      </Typography>
      <TextField
        label="kagent API base path"
        value={value}
        onChange={event => onDataChange?.({ ...data, proxyBasePath: event.target.value })}
        helperText="Must be a path on this Headlamp origin, for example /kagent-api."
        fullWidth
      />
    </Stack>
  );
}
