import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cluster = process.env.KIND_CLUSTER || 'kagent';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed`);
}

function capture(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout;
}

const existing = spawnSync('kind', ['get', 'clusters'], { encoding: 'utf8' });
if (!existing.stdout.split('\n').includes(cluster)) {
  run('kind', ['create', 'cluster', '--name', cluster]);
}
run('kubectl', ['apply', '-f', join(root, 'dev/crds')]);
run('kubectl', [
  'wait',
  '--for=condition=Established',
  'crd',
  '--all',
  '--timeout=120s',
]);
run('kubectl', ['apply', '-f', join(root, 'dev/samples.yaml')]);
run('kubectl', ['apply', '-f', join(root, 'dev/rbac.yaml')]);

const certDir = mkdtempSync(join(tmpdir(), 'kagent-subresources-'));
run('openssl', [
  'req',
  '-x509',
  '-newkey',
  'rsa:2048',
  '-sha256',
  '-days',
  '365',
  '-nodes',
  '-subj',
  '/CN=kagent-subresources.kagent.svc',
  '-addext',
  'subjectAltName=DNS:kagent-subresources.kagent.svc,DNS:kagent-subresources.kagent.svc.cluster.local',
  '-keyout',
  join(certDir, 'tls.key'),
  '-out',
  join(certDir, 'tls.crt'),
]);

const secretYaml = capture('kubectl', [
  '-n',
  'kagent',
  'create',
  'secret',
  'tls',
  'kagent-subresources-tls',
  `--cert=${join(certDir, 'tls.crt')}`,
  `--key=${join(certDir, 'tls.key')}`,
  '--dry-run=client',
  '-o',
  'yaml',
]);
writeFileSync(join(certDir, 'tls-secret.yaml'), secretYaml);
run('kubectl', ['apply', '-f', join(certDir, 'tls-secret.yaml')]);

const script = readFileSync(join(root, 'scripts/mock-subresources-api.mjs'), 'utf8');
const configMap = {
  apiVersion: 'v1',
  kind: 'ConfigMap',
  metadata: { name: 'kagent-subresources', namespace: 'kagent' },
  data: { 'mock-subresources-api.mjs': script },
};
writeFileSync(join(certDir, 'configmap.json'), JSON.stringify(configMap));
run('kubectl', ['apply', '-f', join(certDir, 'configmap.json')]);
const image = 'node:22-alpine';
spawnSync('docker', ['pull', image], { stdio: 'inherit' });
spawnSync('kind', ['load', 'docker-image', image, '--name', cluster], { stdio: 'inherit' });
run('kubectl', ['apply', '-f', join(root, 'dev/subresources.yaml')]);
run('kubectl', ['-n', 'kagent', 'rollout', 'status', 'deploy/kagent-subresources', '--timeout=180s']);
repairClusterIP();
run('kubectl', [
  'wait',
  '--for=condition=Available',
  'apiservice/v1alpha3.subresources.kagent.dev',
  '--timeout=180s',
]);
console.log(`kind cluster ${cluster} is ready with subresources.kagent.dev/v1alpha3`);

function repairClusterIP() {
  const probe = spawnSync(
    'kubectl',
    ['get', '--raw', '/apis/subresources.kagent.dev/v1alpha3'],
    { encoding: 'utf8' }
  );
  if (probe.status === 0) return;
  const svcIP = capture('kubectl', [
    '-n',
    'kagent',
    'get',
    'svc',
    'kagent-subresources',
    '-o',
    'jsonpath={.spec.clusterIP}',
  ]).trim();
  const podIP = capture('kubectl', [
    '-n',
    'kagent',
    'get',
    'pod',
    '-l',
    'app=kagent-subresources',
    '-o',
    'jsonpath={.items[0].status.podIP}',
  ]).trim();
  const node = `${cluster}-control-plane`;
  spawnSync(
    'docker',
    [
      'exec',
      node,
      'sh',
      '-c',
      `iptables-nft -t nat -N KUBE-SVC-KAGENTSUB 2>/dev/null || iptables-nft -t nat -F KUBE-SVC-KAGENTSUB
iptables-nft -t nat -A KUBE-SVC-KAGENTSUB -p tcp -j DNAT --to-destination ${podIP}:8443
iptables-nft -t nat -C KUBE-SERVICES -d ${svcIP}/32 -p tcp --dport 443 -j KUBE-SVC-KAGENTSUB 2>/dev/null || iptables-nft -t nat -I KUBE-SERVICES 1 -d ${svcIP}/32 -p tcp --dport 443 -j KUBE-SVC-KAGENTSUB`,
    ],
    { stdio: 'inherit' }
  );
}
