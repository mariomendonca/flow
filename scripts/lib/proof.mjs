import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { gh, ghJson } from './gh.mjs';
import { flowHome } from './isolate.mjs';
import { npm } from './run.mjs';

const BRANCH = 'flow-proof';
const TYPES = ['.png', '.jpg', '.webm'];
const MAX_BYTES = 10 * 1024 * 1024;
const README = 'Screenshots from flow checks. Not product code.\n';

// Installed once for all projects, so no project gains a dependency. Scripts saved in this folder can import playwright.
export function ensureBrowser() {
  const folder = join(flowHome(), 'browser');
  const ready = join(folder, '.chromium-ready');
  if (existsSync(ready)) return folder;
  mkdirSync(folder, { recursive: true });
  if (!existsSync(join(folder, 'node_modules/playwright'))) npm(['install', '--prefix', folder, 'playwright@1']);
  // Marked only after the browser download worked, so a failed download is tried again.
  npm(['exec', '--prefix', folder, '--', 'playwright', 'install', 'chromium']);
  writeFileSync(ready, '');
  return folder;
}

// Request bodies go through stdin: images are larger than the argument limit.
function post(path, body, method = 'POST') {
  const out = gh(['api', '-X', method, path, '--input', '-'], { input: JSON.stringify(body) });
  return out.trim() ? JSON.parse(out) : {};
}

// An orphan branch, so screenshots never enter the product's history.
function ensureProofBranch(repo) {
  try {
    gh(['api', `repos/${repo}/git/ref/heads/${BRANCH}`]);
    return;
  } catch (error) {
    if (!/not found|404/i.test(error.message)) throw error;
  }
  const tree = post(`repos/${repo}/git/trees`, { tree: [{ path: 'README.md', mode: '100644', type: 'blob', content: README }] });
  const commit = post(`repos/${repo}/git/commits`, { message: 'Start the proof branch', tree: tree.sha, parents: [] });
  post(`repos/${repo}/git/refs`, { ref: `refs/heads/${BRANCH}`, sha: commit.sha });
}

export function uploadProof(prUrl, reportFile, images) {
  const [, repo, pr] = prUrl.match(/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/) ?? [];
  if (!repo) throw new Error(`"${prUrl}" is not a pull request URL`);
  if (!reportFile || !existsSync(reportFile)) throw new Error('Give the report: --report <file>');
  for (const file of images) {
    if (!TYPES.includes(extname(file).toLowerCase())) throw new Error(`${basename(file)}: only ${TYPES.join(', ')} files are proof`);
    if (statSync(file).size > MAX_BYTES) throw new Error(`${basename(file)} is over 10 MB: make it smaller`);
  }

  const { body } = ghJson(['pr', 'view', prUrl, '--json', 'body']);
  const issue = body?.match(/^Card: #(\d+)/m)?.[1] ?? 'none';
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  if (images.length) ensureProofBranch(repo);
  // Numbered, so desktop/after.png and phone/after.png do not land on the same path.
  const links = images.map((file, i) => {
    const path = `card-${issue}/pr-${pr}/${stamp}/${i + 1}-${basename(file)}`;
    post(`repos/${repo}/contents/${path}`, { message: `Proof for #${issue}`, content: readFileSync(file).toString('base64'), branch: BRANCH }, 'PUT');
    return `![${basename(file)}](https://github.com/${repo}/blob/${BRANCH}/${path}?raw=true)`;
  });
  const comment = [readFileSync(reportFile, 'utf8').trim(), ...links].join('\n\n');
  return gh(['pr', 'comment', prUrl, '--body-file', '-'], { input: `${comment}\n` }).trim();
}
