import { ConfigStore, PluginSettingsDetailsProps } from '@kinvolk/headlamp-plugin/lib';
import {
  FormControl,
  FormControlLabel,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import {
  DEFAULT_PROXY_BASE,
  DEFAULT_RUNTIME_MODE,
  normalizeProxyBase,
  normalizeRuntimeMode,
  PLUGIN_NAME,
  RuntimeMode,
  SUBRESOURCES_API,
} from './model';

export interface KagentSettings {
  runtimeMode: RuntimeMode;
  proxyBasePath: string;
}

export const settingsStore = new ConfigStore<KagentSettings>(PLUGIN_NAME);

export function currentRuntimeMode(): RuntimeMode {
  try {
    return normalizeRuntimeMode(settingsStore.get()?.runtimeMode);
  } catch {
    return DEFAULT_RUNTIME_MODE;
  }
}

export function currentProxyBase() {
  try {
    return normalizeProxyBase(settingsStore.get()?.proxyBasePath);
  } catch {
    return DEFAULT_PROXY_BASE;
  }
}

export function KagentSettingsForm({ data, onDataChange }: PluginSettingsDetailsProps) {
  const mode = normalizeRuntimeMode(data?.runtimeMode);
  const value = data?.proxyBasePath ?? DEFAULT_PROXY_BASE;
  return (
    <Stack spacing={2} sx={{ maxWidth: 640 }}>
      <Typography variant="body2" color="text.secondary">
        Agent chat and runtime tabs use the {SUBRESOURCES_API} aggregated API through Headlamp’s
        cluster proxy by default. Switch to a same-origin reverse proxy only when that APIService is
        not installed.
      </Typography>
      <FormControl>
        <RadioGroup
          value={mode}
          onChange={event =>
            onDataChange?.({
              ...data,
              runtimeMode: normalizeRuntimeMode(event.target.value),
              proxyBasePath: value,
            })
          }
        >
          <FormControlLabel
            value="subresources"
            control={<Radio />}
            label={`${SUBRESOURCES_API} (Headlamp cluster proxy)`}
          />
          <FormControlLabel value="proxy" control={<Radio />} label="Same-origin reverse proxy" />
        </RadioGroup>
      </FormControl>
      {mode === 'proxy' && (
        <>
          <Typography variant="body2" color="text.secondary">
            Same-origin path that reverse-proxies kagent A2A and Connect APIs on the Headlamp host.
            Cross-origin URLs are rejected so the browser never needs CORS for agent chat.
          </Typography>
          <TextField
            label="kagent API base path"
            value={value}
            onChange={event =>
              onDataChange?.({ ...data, runtimeMode: mode, proxyBasePath: event.target.value })
            }
            helperText="Must be a path on this Headlamp origin, for example /kagent-api."
            fullWidth
          />
        </>
      )}
    </Stack>
  );
}
