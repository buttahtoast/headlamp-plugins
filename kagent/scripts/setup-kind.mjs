import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cluster = process.env.KIND_CLUSTER || 'kagent';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed`);
}

const existing = spawnSync('kind', ['get', 'clusters'], { encoding: 'utf8' });
if (!existing.stdout.split('\n').includes(cluster)) {
  run('kind', ['create', 'cluster', '--name', cluster]);
}
run('kubectl', ['apply', '-f', join(root, 'dev/crds')]);
run('kubectl', ['apply', '-f', join(root, 'dev/samples.yaml')]);
run('kubectl', ['apply', '-f', join(root, 'dev/rbac.yaml')]);
console.log(`kind cluster ${cluster} is ready`);
