import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { gh } from './gh.mjs';

const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const write = (file, data) => writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
const outside = (catalogue) => catalogue.plugins.filter((p) => p.source?.sha);

export function checkDeps(marketplacePath) {
  return outside(read(marketplacePath)).map(({ name, source, skills }) => {
    const repo = source.url.replace(/^https:\/\/github\.com\/|\.git$/g, '');
    try {
      const latest = gh(['api', `repos/${repo}/commits/HEAD`, '-q', '.sha']).trim();
      // Compare folders, not commits: most commits touch skills we do not use.
      const tree = (sha, path) => gh(['api', `repos/${repo}/git/trees/${sha}:${path}`, '-q', '.sha']).trim();
      const changed = (skills ?? ['.']).map((s) => posix.join(source.path, s)).filter((path) => tree(source.sha, path) !== tree(latest, path));
      return { name, latest, changed, compareUrl: `https://github.com/${repo}/compare/${source.sha}...${latest}` };
    } catch (error) {
      return { name, error: error.message };
    }
  });
}

export function updateDep(marketplacePath, name, sha) {
  if (!/^[0-9a-f]{40}$/.test(sha ?? '')) throw new Error('Give the full version you reviewed: --sha <40 characters>');
  const catalogue = read(marketplacePath);
  const entry = outside(catalogue).find((p) => p.name === name);
  if (!entry) throw new Error(`"${name}" is not one of: ${outside(catalogue).map((p) => p.name).join(', ')}`);
  entry.source.sha = sha;
  write(marketplacePath, catalogue);

  const pluginPath = join(dirname(marketplacePath), 'plugin.json');
  const plugin = read(pluginPath);
  plugin.version = plugin.version.replace(/\d+$/, (n) => Number(n) + 1);
  write(pluginPath, plugin);
}
