import { chromium } from 'playwright-core';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const demoDir = '/agent/repos/headlamp-plugins/kagent/demo';
const videoDir = '/tmp/kagent-walkthrough';
fs.mkdirSync(demoDir, { recursive: true });
fs.rmSync(videoDir, { recursive: true, force: true });
fs.mkdirSync(videoDir, { recursive: true });

const ADMIN = 'http://127.0.0.1:4466';
const VIEWER = 'http://127.0.0.1:4468';
const OWNER = 'http://127.0.0.1:4469';

async function launch(record = false) {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 980 },
    recordVideo: record ? { dir: videoDir, size: { width: 1440, height: 980 } } : undefined,
    colorScheme: 'light',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(25000);
  await page.goto(`${ADMIN}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    sessionStorage.clear();
    localStorage.clear();
  });
  return { browser, context, page };
}

async function settle(page, ms = 700) {
  await page.mouse.move(0, 0);
  await page.waitForTimeout(ms);
}

async function shot(page, name) {
  await settle(page, 500);
  const dest = path.join(demoDir, name);
  await page.screenshot({ path: dest, fullPage: false });
  console.log('shot', name);
}

async function goto(page, url, ready) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  if (ready) await page.getByText(ready, { exact: false }).first().waitFor();
  await settle(page, 900);
}

async function clickTab(page, name) {
  await page.getByRole('tab', { name }).click();
  await settle(page, 900);
}

async function waitForChatReady(page) {
  await page.getByPlaceholder('Message the agent').waitFor();
  await page.getByText('Streaming', { exact: true }).waitFor({ timeout: 20000 });
  await page.getByPlaceholder('Message the agent').waitFor({ state: 'visible' });
  await page.waitForFunction(() => {
    const box = document.querySelector('textarea[placeholder="Message the agent"]');
    return Boolean(box && !box.disabled);
  });
}

function morningCheckRow(page) {
  return page.getByRole('button', { name: /Morning check Dec 29/ });
}

async function openMorningCheck(page) {
  const row = morningCheckRow(page);
  await row.scrollIntoViewIfNeeded();
  await row.click();
  await page.getByText('Summarize this agent').first().waitFor();
  await row.scrollIntoViewIfNeeded();
  await settle(page, 600);
}

async function sendChat(page, text) {
  await waitForChatReady(page);
  const startNew = page.getByRole('button', { name: 'New session', exact: true });
  if (await startNew.count()) {
    await startNew.click();
    await settle(page, 400);
  }
  const box = page.getByPlaceholder('Message the agent');
  await box.waitFor();
  await box.click();
  await box.fill(text);
  await box.press('Enter');
  await page.getByText('Code sample for', { exact: false }).first().waitFor({ timeout: 20000 });
  await page.getByText('Completed', { exact: true }).first().waitFor({ timeout: 20000 });
  await page.mouse.move(0, 0);
  await settle(page, 1000);
}

async function openYaml(page) {
  const edit = page.getByRole('button', { name: /^Edit$/i });
  const view = page.getByRole('button', { name: /View YAML|View/i });
  if (await edit.count()) {
    await edit.first().click();
  } else {
    await page.locator('[aria-label="Edit"], [aria-label="View YAML"], [data-testid="edit"]').first().click();
  }
  await page.getByText('Hide Managed Fields').waitFor();
  await settle(page, 800);
}

async function closeYaml(page) {
  const close = page.getByRole('button', { name: /^Close$/i });
  if (await close.count()) await close.first().click();
  else await page.keyboard.press('Escape');
  await settle(page, 500);
}

async function setDark(page) {
  await goto(page, `${ADMIN}/settings/general`, 'General');
  const dark = page.getByRole('button', { name: /dark/i }).or(page.getByText('Dark', { exact: true }));
  if (await dark.count()) {
    await dark.first().click();
  } else {
    await page.evaluate(() => {
      localStorage.setItem('headlampTheme', 'dark');
      localStorage.setItem('theme', 'dark');
    });
  }
  await settle(page, 600);
}

async function setLight(page) {
  await goto(page, `${ADMIN}/settings/general`, 'General');
  const light = page.getByRole('button', { name: /light/i }).or(page.getByText('Light', { exact: true }));
  if (await light.count()) await light.first().click();
  await settle(page, 600);
}

async function captureScreenshots() {
  const { browser, page } = await launch(false);

  await goto(page, `${ADMIN}/c/kind-kagent/kagent`, 'kagent');
  await page.getByRole('row', { name: /Agents/ }).getByText('2').waitFor();
  await shot(page, '01-overview.png');
  await shot(page, '32-chat-sidebar-entry.png');

  const lists = [
    ['02-agents.png', '/c/kind-kagent/kagent/agents', 'Agents'],
    ['03-agenttemplates.png', '/c/kind-kagent/kagent/agenttemplates', 'Agent templates'],
    ['04-harnesses.png', '/c/kind-kagent/kagent/harnesses', 'Harnesses'],
    ['05-modelconfigs.png', '/c/kind-kagent/kagent/modelconfigs', 'Model configs'],
    ['06-egresspolicies.png', '/c/kind-kagent/kagent/egresspolicies', 'Egress policies'],
    ['07-remotemcpservers.png', '/c/kind-kagent/kagent/remotemcpservers', 'Remote MCP servers'],
    ['09-workerpools.png', '/c/kind-kagent/kagent/workerpools', 'Worker pools'],
    ['10-sandboxconfigs.png', '/c/kind-kagent/kagent/sandboxconfigs', 'Sandbox configs'],
  ];
  for (const [file, route, ready] of lists) {
    await goto(page, `${ADMIN}${route}`, ready);
    await shot(page, file);
  }

  await goto(page, `${ADMIN}/c/kind-kagent/kagent/agents/kagent/assistant`, 'Agent: assistant');
  await shot(page, '11-agent-detail.png');
  await page.getByRole('heading', { name: 'Events' }).scrollIntoViewIfNeeded();
  await shot(page, '11-agent-conditions.png');

  await openYaml(page);
  await shot(page, '11-agent-yaml.png');
  await closeYaml(page);

  await goto(page, `${ADMIN}/c/kind-kagent/kagent/harnesses/kagent/kagent-default`, 'Harness: kagent-default');
  await shot(page, '12-harness-detail.png');
  await goto(page, `${ADMIN}/c/kind-kagent/kagent/workerpools/kagent/kagent-default`, 'WorkerPool');
  await shot(page, '14-workerpool-detail.png');
  await goto(page, `${ADMIN}/c/kind-kagent/kagent/sandboxconfigs`, 'Sandbox configs');
  await page.getByRole('link', { name: /.*/ }).nth(0);
  const sandboxLink = page.locator('table a').first();
  await sandboxLink.click();
  await page.getByText('SandboxConfig').first().waitFor();
  await shot(page, '15-sandboxconfig-detail.png');

  await goto(page, `${ADMIN}/c/kind-kagent/kagent/agents/kagent/assistant`, 'Agent: assistant');
  await clickTab(page, 'Chat');
  await waitForChatReady(page);
  await page.getByRole('button', { name: 'Open Chat page' }).waitFor();
  await shot(page, '16-agent-card.png');
  await shot(page, '17-chat-light.png');
  await sendChat(page, 'Show a code sample');
  await shot(page, '17-chat-stream.png');
  await shot(page, '26-chat-sidebar-sessions.png');
  await page.getByRole('button', { name: 'Open Chat page' }).waitFor();
  await shot(page, '37-agent-chat-open-page.png');

  await openMorningCheck(page);
  await shot(page, '27-session-reopened-with-history.png');
  await page.getByRole('button', { name: 'New session', exact: true }).click();
  await settle(page, 600);
  await shot(page, '28-new-session-sidebar.png');

  await openMorningCheck(page);
  await clickTab(page, 'Overview');
  await page.getByRole('heading', { name: 'Conditions' }).waitFor();
  await clickTab(page, 'Chat');
  await page.getByText('Summarize this agent').first().waitFor();
  await morningCheckRow(page).scrollIntoViewIfNeeded();
  await shot(page, '29-session-restored-after-leaving-chat.png');

  await goto(page, `${ADMIN}/c/kind-kagent/kagent/agents`, 'Agents');
  await page.getByRole('link', { name: 'assistant', exact: true }).click();
  await page.getByText('Agent: assistant').waitFor();
  await clickTab(page, 'Chat');
  await page.getByText('Summarize this agent').first().waitFor();
  await morningCheckRow(page).scrollIntoViewIfNeeded();
  await shot(page, '30-session-continued-after-reopen.png');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByText('Agent: assistant').waitFor();
  await clickTab(page, 'Chat');
  await page.getByText('Summarize this agent').first().waitFor();
  await morningCheckRow(page).scrollIntoViewIfNeeded();
  await shot(page, '31-session-restored-after-restart.png');

  await clickTab(page, 'Sessions');
  await page.getByText('user@example.com').waitFor();
  await page.getByRole('row', { name: /Morning check/ }).scrollIntoViewIfNeeded();
  await page.getByRole('row', { name: /Afternoon review/ }).scrollIntoViewIfNeeded();
  await shot(page, '18-sessions.png');
  await page.getByRole('row', { name: /Morning check/ }).getByRole('button', { name: 'Use in chat' }).click();
  await page.getByText('Summarize this agent').waitFor();
  await morningCheckRow(page).scrollIntoViewIfNeeded();
  await settle(page, 800);
  await shot(page, '38-use-in-chat-dedicated-page.png');

  await goto(page, `${ADMIN}/c/kind-kagent/kagent/agents/kagent/assistant`, 'Agent: assistant');
  await clickTab(page, 'Tasks');
  await page.getByText('task-1').waitFor();
  await shot(page, '18-tasks.png');
  await clickTab(page, 'Memory');
  await page.getByText('mem-1').waitFor();
  await shot(page, '18-memory.png');
  await clickTab(page, 'Scheduled runs');
  await page.getByText('Weekday summary').waitFor();
  await shot(page, '18-scheduled-runs.png');
  await clickTab(page, 'Sandboxes');
  await page.getByText('scratch').waitFor();
  await shot(page, '18-sandboxes.png');
  await clickTab(page, 'Checkpoints');
  await page.getByText('After first reply').waitFor();
  await shot(page, '18-checkpoints.png');

  await setDark(page);
  await goto(page, `${ADMIN}/c/kind-kagent/kagent/agents/kagent/assistant`, 'Agent: assistant');
  await clickTab(page, 'Chat');
  await waitForChatReady(page);
  await sendChat(page, 'Show a code sample');
  await shot(page, '17-chat-dark.png');
  await setLight(page);

  await goto(page, `${ADMIN}/c/kind-kagent/kagent/chat`, 'Chat');
  await morningCheckRow(page).waitFor();
  await shot(page, '33-chat-page-sessions.png');
  await openMorningCheck(page);
  await shot(page, '34-chat-page-history.png');
  await page.getByLabel('Rename Morning check').click();
  await page.getByLabel('Session name').waitFor();
  await shot(page, '35-chat-page-renamed.png');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'New session', exact: true }).click();
  await settle(page, 600);
  await shot(page, '36-chat-page-new-session.png');

  await goto(page, `${ADMIN}/settings/plugins`, 'Plugins');
  const kagentPlugin = page.getByText('kagent', { exact: true }).first();
  if (await kagentPlugin.count()) await kagentPlugin.click();
  await settle(page, 800);
  await shot(page, '25-plugin-settings.png');

  await browser.close();

  const owner = await launch(false);
  await goto(owner.page, `${OWNER}/c/kind-kagent-owner/kagent/harnesses/team-a/tenant-harness`, 'Harness: tenant-harness');
  await shot(owner.page, '19-owner-harness-write.png');
  await goto(owner.page, `${OWNER}/c/kind-kagent-owner/kagent/workerpools/team-a/tenant-pool`, 'WorkerPool: tenant-pool');
  await shot(owner.page, '20-owner-workerpool-write.png');
  await goto(owner.page, `${OWNER}/c/kind-kagent-owner/kagent/agents/team-a/tenant-assistant`, 'Agent: tenant-assistant');
  await clickTab(owner.page, 'Chat');
  await waitForChatReady(owner.page);
  await sendChat(owner.page, 'Show a code sample');
  await shot(owner.page, '21-owner-chat-stream.png');
  await owner.browser.close();

  const viewer = await launch(false);
  await goto(viewer.page, `${VIEWER}/c/kind-kagent-viewer/kagent/agents/team-a/tenant-assistant`, 'Agent: tenant-assistant');
  await shot(viewer.page, '22-viewer-agent-readonly.png');
  await clickTab(viewer.page, 'Chat');
  await viewer.page.getByText('Chat requires', { exact: false }).waitFor();
  await shot(viewer.page, '23-viewer-chat-gated.png');
  await goto(viewer.page, `${VIEWER}/c/kind-kagent-viewer/kagent/harnesses/team-a/tenant-harness`, 'Harness: tenant-harness');
  await shot(viewer.page, '24-viewer-harness-readonly.png');
  await goto(
    viewer.page,
    `${VIEWER}/c/kind-kagent-viewer/kagent/chat?namespace=team-a&name=tenant-assistant`,
    'Chat'
  );
  await viewer.page.getByText('Chat requires', { exact: false }).waitFor();
  await shot(viewer.page, '39-viewer-chat-gated.png');
  await viewer.browser.close();
}

async function walkthrough() {
  const { browser, context, page } = await launch(true);

  await goto(page, `${ADMIN}/c/kind-kagent/kagent`, 'kagent');
  await page.getByRole('row', { name: /Agents/ }).getByText('2').waitFor();
  await settle(page, 1400);
  await goto(page, `${ADMIN}/c/kind-kagent/kagent/agents`, 'Agents');
  await page.getByRole('link', { name: 'assistant', exact: true }).waitFor();
  await page.waitForTimeout(1200);
  await page.getByRole('link', { name: 'assistant', exact: true }).click();
  await page.getByText('Agent: assistant').waitFor();
  await page.getByRole('heading', { name: 'Conditions' }).waitFor();
  await settle(page, 1200);
  await page.getByRole('heading', { name: 'Conditions' }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(1000);
  await page.getByRole('heading', { name: 'Events' }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(1000);

  await openYaml(page);
  await page.getByText('kind: Agent').first().waitFor();
  await page.waitForTimeout(1600);
  await closeYaml(page);

  await clickTab(page, 'Chat');
  await waitForChatReady(page);
  await page.getByRole('button', { name: 'Open Chat page' }).waitFor();
  await page.waitForTimeout(1000);
  await sendChat(page, 'Show a code sample');
  await page.waitForTimeout(1200);

  await clickTab(page, 'Sessions');
  await page.getByText('user@example.com').waitFor();
  await page.getByRole('row', { name: /Morning check/ }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  await page.getByRole('row', { name: /Morning check/ }).getByRole('button', { name: 'Use in chat' }).click();
  await page.getByText('Summarize this agent').waitFor();
  await morningCheckRow(page).scrollIntoViewIfNeeded();
  await settle(page, 1400);

  await goto(page, `${ADMIN}/c/kind-kagent/kagent/chat`, 'Chat');
  await morningCheckRow(page).waitFor();
  await page.waitForTimeout(1000);
  await openMorningCheck(page);
  await settle(page, 1400);

  await goto(page, `${ADMIN}/c/kind-kagent/kagent/agents/kagent/assistant`, 'Agent: assistant');
  await clickTab(page, 'Chat');
  await page.getByLabel('Chat').getByText('Summarize this agent').waitFor();
  await settle(page, 1200);

  for (const tab of ['Tasks', 'Memory', 'Scheduled runs', 'Sandboxes', 'Checkpoints']) {
    await clickTab(page, tab);
    await page.getByRole('heading', { name: tab === 'Scheduled runs' ? 'Scheduled runs' : tab }).waitFor();
    await page.waitForTimeout(1000);
  }

  await goto(page, `${ADMIN}/c/kind-kagent/kagent/agenttemplates`, 'Agent templates');
  await page.getByRole('link', { name: 'assistant-template' }).waitFor();
  await settle(page, 1200);
  await goto(page, `${ADMIN}/c/kind-kagent/kagent/harnesses/kagent/kagent-default`, 'Harness: kagent-default');
  await page.getByText('kagent-default').first().waitFor();
  await page.waitForTimeout(1100);
  await goto(page, `${ADMIN}/c/kind-kagent/kagent/modelconfigs`, 'Model configs');
  await page.getByRole('link', { name: 'default-model-config' }).first().waitFor();
  await page.waitForTimeout(1000);
  await goto(page, `${ADMIN}/c/kind-kagent/kagent/workerpools/kagent/kagent-default`, 'WorkerPool');
  await page.getByText('WorkerPool: kagent-default').waitFor();
  await page.waitForTimeout(1100);
  await goto(page, `${ADMIN}/c/kind-kagent/kagent/sandboxconfigs`, 'Sandbox configs');
  await page.getByRole('link', { name: 'gvisor-default' }).waitFor();
  await page.waitForTimeout(1000);
  await goto(page, `${ADMIN}/settings/plugins`, 'Plugins');
  await page.getByText('kagent', { exact: true }).first().waitFor();
  await page.waitForTimeout(1100);

  await goto(page, `${OWNER}/c/kind-kagent-owner/kagent/agents/team-a/tenant-assistant`, 'Agent: tenant-assistant');
  await page.getByText('kind-kagent-owner').waitFor();
  await page.getByRole('heading', { name: 'Events' }).waitFor();
  await settle(page, 1400);
  await clickTab(page, 'Chat');
  await waitForChatReady(page);
  await sendChat(page, 'Show a code sample');
  await page.waitForTimeout(1000);
  await goto(page, `${OWNER}/c/kind-kagent-owner/kagent/harnesses/team-a/tenant-harness`, 'Harness: tenant-harness');
  await page.getByText('tenant-pool').waitFor();
  await settle(page, 1400);

  await goto(page, `${VIEWER}/c/kind-kagent-viewer/kagent/agents/team-a/tenant-assistant`, 'Agent: tenant-assistant');
  await page.getByText('kind-kagent-viewer').waitFor();
  await page.getByRole('heading', { name: 'Events' }).waitFor();
  await settle(page, 1400);
  await clickTab(page, 'Chat');
  await page.getByText('Chat requires', { exact: false }).waitFor();
  await page.waitForTimeout(1400);
  await goto(page, `${VIEWER}/c/kind-kagent-viewer/kagent/harnesses/team-a/tenant-harness`, 'Harness: tenant-harness');
  await page.getByText('tenant-pool').waitFor();
  await settle(page, 1400);

  await settle(page, 800);
  await context.close();
  await browser.close();

  const recorded = fs.readdirSync(videoDir).find(name => name.endsWith('.webm'));
  if (!recorded) throw new Error('walkthrough video was not recorded');
  const dest = path.join(demoDir, 'kagent_headlamp_kind_walkthrough.mp4');
  const converted = spawnSync(
    'ffmpeg',
    [
      '-y',
      '-i',
      path.join(videoDir, recorded),
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      dest,
    ],
    { stdio: 'inherit' }
  );
  if (converted.status !== 0) throw new Error('failed to convert walkthrough video');
}

const mode = process.argv[2] || 'all';
if (mode === 'screenshots' || mode === 'all') await captureScreenshots();
if (mode === 'walkthrough' || mode === 'all') await walkthrough();
console.log('done');
