import {
  registerPluginSettings,
  registerRoute,
  registerSidebarEntry,
} from '@kinvolk/headlamp-plugin/lib';
import { KagentChatPage } from './ChatPage';
import { resources } from './model';
import { KagentSettingsForm } from './settings';
import { KagentPage } from './ui';

registerSidebarEntry({
  parent: null,
  name: 'kagent',
  label: 'kagent',
  icon: 'mdi:robot-outline',
  url: '/kagent',
});

registerSidebarEntry({
  parent: 'kagent',
  name: 'kagent-overview',
  label: 'Overview',
  url: '/kagent',
  icon: 'mdi:view-dashboard-outline',
});

registerRoute({
  path: '/kagent',
  name: 'kagent-overview',
  sidebar: 'kagent-overview',
  exact: true,
  component: () => <KagentPage view="overview" />,
});

registerSidebarEntry({
  parent: 'kagent',
  name: 'kagent-chat',
  label: 'Chat',
  url: '/kagent/chat',
  icon: 'mdi:chat-outline',
});

registerRoute({
  path: '/kagent/chat',
  name: 'kagent-chat',
  sidebar: 'kagent-chat',
  exact: true,
  component: () => <KagentChatPage />,
});

for (const descriptor of Object.values(resources)) {
  registerSidebarEntry({
    parent: 'kagent',
    name: `kagent-${descriptor.id}`,
    label: descriptor.label,
    url: `/kagent/${descriptor.id}`,
    icon: descriptor.icon,
  });
  registerRoute({
    path: `/kagent/${descriptor.id}`,
    name: `kagent-${descriptor.id}`,
    sidebar: `kagent-${descriptor.id}`,
    exact: true,
    component: () => <KagentPage view={descriptor.id} />,
  });
  registerRoute({
    path: descriptor.namespaced
      ? `/kagent/${descriptor.id}/:namespace/:name`
      : `/kagent/${descriptor.id}/:name`,
    name: `kagent-${descriptor.kind.toLowerCase()}`,
    sidebar: `kagent-${descriptor.id}`,
    exact: true,
    component: () => <KagentPage view={descriptor.id} detail />,
  });
}

registerPluginSettings('kagent', KagentSettingsForm, true);
