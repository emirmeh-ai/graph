import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(new URL(`../src-tauri/${p}`, import.meta.url), 'utf8');
const conf = JSON.parse(read('tauri.conf.json'));
const caps = JSON.parse(read('capabilities/default.json'));

describe('tauri desktop config (static privacy checks)', () => {
  it('has no plugins section and no updater', () => {
    expect(conf.plugins ?? {}).toEqual({});
    expect(JSON.stringify(conf)).not.toMatch(/updater|pubkey|endpoints/i);
    expect(conf.bundle.createUpdaterArtifacts).toBeUndefined();
  });

  it('Cargo.toml depends on no plugin crates', () => {
    const cargo = read('Cargo.toml');
    expect(cargo).not.toMatch(/tauri-plugin-/);
    expect(cargo).not.toMatch(/reqwest|hyper|ureq/);
  });

  it('capabilities grant core only (no http, fs, shell, dialog, updater)', () => {
    expect(caps.permissions).toEqual(['core:default']);
  });

  it('CSP has no external origins and matches the web build policy shape', () => {
    const csp: string = conf.app.security.csp;
    expect(csp).not.toMatch(/https?:\/\/(?!ipc\.localhost)/);
    expect(csp).not.toMatch(/\*/);
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain("connect-src 'self' ipc: http://ipc.localhost");
    expect(csp).toContain("object-src 'none'");
  });

  it('serves the built web app', () => {
    expect(conf.build.frontendDist).toBe('../dist');
    expect(conf.build.devUrl).toBe('http://localhost:5173');
  });
});
