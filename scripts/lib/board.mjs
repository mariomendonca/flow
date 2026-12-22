import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { gh, ghIsRecent, ghJson } from './gh.mjs';

const TITLE = 'Flow';
const COLORS = { Ideas: 'GRAY', Ready: 'BLUE', Building: 'YELLOW', 'Needs you': 'RED', 'In batch': 'PURPLE', Done: 'GREEN' };
export const COLUMNS = Object.keys(COLORS);

const home = () => process.env.FLOW_HOME ?? join(homedir(), '.flow');
const configFile = () => join(home(), 'config.json');

export function readConfig() {
  return existsSync(configFile()) ? JSON.parse(readFileSync(configFile(), 'utf8')) : null;
}

export function requireBoard() {
  const config = readConfig();
  if (!config) throw new Error('There is no board yet. Run: flow board init');
  if (!ghIsRecent()) throw new Error('flow needs GitHub CLI 2.97 or newer. Update it: https://cli.github.com');
  return config;
}

// A column that already exists keeps its id, so GitHub's own "closed issue goes to Done" rule still finds it.
function setColumns(fieldId, existing) {
  const id = (name) => existing.find((o) => o.name === name)?.id;
  const options = COLUMNS.map((name) => `{${id(name) ? `id: "${id(name)}", ` : ''}name: "${name}", color: ${COLORS[name]}, description: ""}`).join(', ');
  const query = `mutation { updateProjectV2Field(input: {fieldId: "${fieldId}", singleSelectOptions: [${options}]}) { projectV2Field { ... on ProjectV2SingleSelectField { id } } } }`;
  gh(['api', 'graphql', '-f', `query=${query}`]);
}

export function initBoard() {
  const saved = readConfig();
  if (saved) return { ...saved, created: false };

  const { projects } = ghJson(['project', 'list', '--owner', '@me', '-L', '200', '--format', 'json']);
  const existing = projects.find((p) => p.title === TITLE);
  const project = existing ?? ghJson(['project', 'create', '--owner', '@me', '--title', TITLE, '--format', 'json']);

  const { fields } = ghJson(['project', 'field-list', String(project.number), '--owner', '@me', '--format', 'json']);
  const status = fields.find((f) => f.name === 'Status');
  const ready = status.options.map((o) => o.name).join() === COLUMNS.join();
  if (!ready) {
    // An empty board is one that an interrupted init left behind; one with cards belongs to the user.
    if (existing && existing.items?.totalCount !== 0) {
      throw new Error(`The board "${TITLE}" exists with other columns: ${project.url}\nRename it, or give it these columns: ${COLUMNS.join(', ')}`);
    }
    setColumns(status.id, status.options);
  }

  const config = { number: project.number, url: project.url };
  mkdirSync(home(), { recursive: true });
  writeFileSync(configFile(), `${JSON.stringify(config, null, 2)}\n`);
  return { ...config, created: !existing };
}

export function checkColumn(status) {
  if (!COLUMNS.includes(status)) throw new Error(`There is no column "${status}". Use one of: ${COLUMNS.join(', ')}`);
}

export function placeOnBoard(issueUrl, status) {
  checkColumn(status);
  const number = String(requireBoard().number);
  gh(['project', 'item-add', number, '--owner', '@me', '--url', issueUrl]);
  gh(['project', 'item-edit', number, '--owner', '@me', '--url', issueUrl, '--field', 'Status', '--value', status]);
}

export function listBoard() {
  const { items } = ghJson(['project', 'item-list', String(requireBoard().number), '--owner', '@me', '-L', '500', '--format', 'json']);
  return items.map((item) => ({
    title: item.title,
    url: item.content?.url ?? '',
    repo: item.content?.repository ?? '',
    status: item.status ?? 'No column',
    labels: item.labels ?? [],
  }));
}

// The saved config can outlive the board, for example when it was deleted on GitHub.
export function boardExists(config) {
  try {
    gh(['project', 'view', String(config.number), '--owner', '@me', '--format', 'json']);
    return true;
  } catch (error) {
    if (/could not resolve|not found/i.test(error.message)) return false;
    throw error;
  }
}
