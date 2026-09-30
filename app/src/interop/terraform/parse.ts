/**
 * `terraform show -json` (state or plan) to a flat resource list plus the references between them.
 * Pure: no DOM, no engine. Untrusted input: every read goes through `own()` so `__proto__`-style keys are inert,
 * and nothing here copies attribute values into output (that is `attrs.ts`, an allow-list).
 */

export type TfSource = 'state' | 'plan';

export interface TfAddress {
  /** Module segments with instance keys, for example `module.app["a"]`. */
  modules: string[];
  mode: 'managed' | 'data';
  type: string;
  name: string;
  index?: string;
}

export interface TfResource {
  address: string;
  type: string;
  name: string;
  index?: string;
  /** Module instance path, for example `['module.app["a"]']`. */
  modules: string[];
  /** Module names only (no instance keys): the key used to join with the plan's `configuration`. */
  scope: string[];
  provider: string;
  /** Raw values; only `attrs.ts` and id matching read them. Never emitted wholesale. */
  values: unknown;
  sensitive: unknown;
  dependsOn: string[];
}

export interface TfConfig {
  /** `scopeKey|type.name` to the references and explicit dependencies of that resource. */
  resources: Map<string, { refs: string[]; dependsOn: string[] }>;
  /** `scopeKey:output` to the references its expression holds. */
  outputs: Map<string, string[]>;
  /** scopeKey of a child module to its call inputs (input name to the references in the parent's scope). */
  calls: Map<string, Map<string, string[]>>;
}

export interface TfParsed {
  source: TfSource;
  terraformVersion: string;
  resources: TfResource[];
  /** Data sources skipped. */
  dataSkipped: number;
  config?: TfConfig;
  warnings: string[];
}

export const MAX_RESOURCES = 20000;
const MAX_DEPTH = 32;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const own = (o: unknown, k: string): unknown => (isObj(o) && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Splits on dots that are outside `[...]` and quotes. */
export function splitDots(s: string): string[] {
  const out: string[] = [];
  let cur = '';
  let depth = 0;
  let quote = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      cur += c;
      if (c === '\\') cur += s[++i] ?? '';
      else if (c === '"') quote = false;
    } else if (c === '"') {
      quote = true;
      cur += c;
    } else if (c === '[') {
      depth++;
      cur += c;
    } else if (c === ']') {
      depth = Math.max(0, depth - 1);
      cur += c;
    } else if (c === '.' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

const splitIndex = (seg: string): { base: string; index?: string } => {
  const i = seg.indexOf('[');
  return i < 0 ? { base: seg } : { base: seg.slice(0, i), index: seg.slice(i + 1, seg.endsWith(']') ? -1 : undefined) };
};

/** `module.a["k"].aws_vpc.main[0]`, `data.aws_ami.x`, `aws_vpc.main`. Undefined when it does not look like a resource address. */
export function parseAddress(addr: string): TfAddress | undefined {
  const parts = splitDots(addr);
  const modules: string[] = [];
  let i = 0;
  while (parts[i] === 'module' && parts.length - i > 2) {
    modules.push(`module.${parts[i + 1]}`);
    i += 2;
  }
  let mode: 'managed' | 'data' = 'managed';
  if (parts[i] === 'data') {
    mode = 'data';
    i++;
  }
  if (parts.length - i !== 2 || !parts[i] || !parts[i + 1]) return undefined;
  const type = parts[i];
  const nm = splitIndex(parts[i + 1]);
  return { modules, mode, type, name: nm.base, ...(nm.index !== undefined ? { index: nm.index } : {}) };
}

/** `module.a["k"]` to `a`. */
export const moduleName = (seg: string): string => splitIndex(seg.slice('module.'.length)).base;

export const scopeKey = (names: string[]) => names.join('/');

function checkVersion(j: Record<string, unknown>): void {
  const fv = str(j.format_version);
  if (!fv) throw new Error('Not a `terraform show -json` file: no format_version.');
  const m = /^(\d+)\.(\d+)/.exec(fv);
  if (!m) throw new Error(`Unrecognised format_version "${fv.slice(0, 20)}".`);
  if (Number(m[1]) > 1) throw new Error(`Unsupported format_version "${fv.slice(0, 20)}": this importer reads major versions 0 and 1.`);
}

function collectRefs(node: unknown, out: string[], depth = 0): void {
  if (depth > 40 || out.length > 2000) return;
  if (Array.isArray(node)) {
    for (const x of node) collectRefs(x, out, depth + 1);
  } else if (isObj(node)) {
    for (const r of strList(own(node, 'references'))) {
      if (out.length > 2000) break;
      out.push(r);
    }
    for (const k of Object.keys(node)) if (k !== 'references') collectRefs(node[k], out, depth + 1);
  }
}

function readConfig(root: unknown): TfConfig {
  const cfg: TfConfig = { resources: new Map(), outputs: new Map(), calls: new Map() };
  const walk = (mod: unknown, names: string[], depth: number) => {
    if (depth > MAX_DEPTH || !isObj(mod)) return;
    const key = scopeKey(names);
    const resources = own(mod, 'resources');
    for (const r of Array.isArray(resources) ? resources : []) {
      const type = str(own(r, 'type'));
      const name = str(own(r, 'name'));
      if (!type || !name) continue;
      const refs: string[] = [];
      collectRefs(own(r, 'expressions'), refs);
      const mode = own(r, 'mode') === 'data' ? 'data.' : '';
      cfg.resources.set(`${key}|${mode}${type}.${name}`, { refs, dependsOn: strList(own(r, 'depends_on')) });
    }
    const outputs = own(mod, 'outputs');
    if (isObj(outputs)) {
      for (const o of Object.keys(outputs)) {
        const refs: string[] = [];
        collectRefs(own(outputs[o], 'expression'), refs);
        cfg.outputs.set(`${key}:${o}`, refs);
      }
    }
    const calls = own(mod, 'module_calls');
    if (isObj(calls)) {
      for (const c of Object.keys(calls)) {
        const call = calls[c];
        const inputs = new Map<string, string[]>();
        const ex = own(call, 'expressions');
        if (isObj(ex)) {
          for (const k of Object.keys(ex)) {
            const refs: string[] = [];
            collectRefs(ex[k], refs);
            inputs.set(k, refs);
          }
        }
        cfg.calls.set(scopeKey([...names, c]), inputs);
        walk(own(call, 'module'), [...names, c], depth + 1);
      }
    }
  };
  walk(root, [], 0);
  return cfg;
}

export function parseTerraform(text: string): TfParsed {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('Not valid JSON. Run `terraform show -json` (state) or `terraform show -json <planfile>` (plan) and import that output.');
  }
  if (!isObj(j)) throw new Error('Not a `terraform show -json` file: the top level is not an object.');
  checkVersion(j);
  const warnings: string[] = [];
  const planRoot = own(own(j, 'planned_values'), 'root_module');
  const stateRoot = own(own(j, 'values'), 'root_module');
  const isPlan = isObj(planRoot);
  const root = isPlan ? planRoot : stateRoot;
  if (!isObj(root)) {
    if (own(j, 'values') === undefined && own(j, 'planned_values') === undefined) {
      throw new Error('No values.root_module (state) or planned_values.root_module (plan) found. A plan saved with `terraform plan -out` is binary: run `terraform show -json <planfile>`.');
    }
    throw new Error('The file holds no resources.');
  }

  const resources: TfResource[] = [];
  let dataSkipped = 0;
  const walk = (mod: Record<string, unknown>, depth: number) => {
    if (depth > MAX_DEPTH) {
      warnings.push('Modules nested deeper than 32 levels were skipped.');
      return;
    }
    const rs = own(mod, 'resources');
    for (const r of Array.isArray(rs) ? rs : []) {
      const address = str(own(r, 'address'));
      const a = address ? parseAddress(address) : undefined;
      if (!address || !a) continue;
      if (own(r, 'mode') === 'data' || a.mode === 'data') {
        dataSkipped++;
        continue;
      }
      if (resources.length >= MAX_RESOURCES) throw new Error(`More than ${MAX_RESOURCES} resources: too large to draw. Split the configuration.`);
      resources.push({
        address,
        type: a.type,
        name: a.name,
        ...(a.index !== undefined ? { index: a.index } : {}),
        modules: a.modules,
        scope: a.modules.map(moduleName),
        provider: str(own(r, 'provider_name')) ?? '',
        values: own(r, 'values'),
        sensitive: own(r, 'sensitive_values'),
        dependsOn: strList(own(r, 'depends_on')),
      });
    }
    const cms = own(mod, 'child_modules');
    for (const c of Array.isArray(cms) ? cms : []) if (isObj(c)) walk(c, depth + 1);
  };
  walk(root, 0);

  const parsed: TfParsed = { source: isPlan ? 'plan' : 'state', terraformVersion: str(j.terraform_version) ?? '', resources, dataSkipped, warnings };
  if (isPlan) {
    parsed.config = readConfig(own(own(j, 'configuration'), 'root_module'));
    warnings.push('Plan file: resources the plan destroys are not shown, and values unknown until apply (such as ids) are absent.');
  }
  return parsed;
}
