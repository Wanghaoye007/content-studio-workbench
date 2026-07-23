import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function read(path: string) {
  return readFileSync(`${process.cwd()}/${path}`, 'utf8');
}

function ruleBodies(source: string, selector: string) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return Array.from(source.matchAll(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 'g')))
    .map((match) => match[1]);
}

describe('global app shell stylesheet contract', () => {
  it('defines one canonical desktop, mobile, and header geometry', () => {
    const shell = read('src/client/styles/app-shell.css');

    expect(shell).toContain('--app-nav-size: 68px;');
    expect(shell).toContain('--app-nav-mobile-size: 52px;');
    expect(shell).toContain('--app-header-size: 64px;');
    const frameBody = ruleBodies(shell, '.app-frame').join('\n');
    const desktopNavBody = ruleBodies(shell, '.app-frame > .nav-rail').join('\n');

    expect(frameBody).toMatch(/height:\s*100dvh/);
    expect(frameBody).toMatch(
      /grid-template-columns:\s*var\(--app-nav-size\) minmax\(0, 1fr\)/,
    );
    expect(desktopNavBody).toMatch(
      /grid-column:\s*1;[\s\S]*grid-row:\s*1;[\s\S]*width:\s*var\(--app-nav-size\)[\s\S]*height:\s*100dvh/,
    );
    expect(ruleBodies(shell, '.app-frame > .workspace').join('\n')).toMatch(/grid-column:\s*2/);
    expect(shell).toMatch(
      /@media \(max-width: 767px\)[\s\S]*grid-template-rows:\s*var\(--app-nav-mobile-size\) minmax\(0, 1fr\)/,
    );
    expect(shell).toMatch(
      /@media \(max-width: 767px\)[\s\S]*?\.app-frame > \.nav-rail\s*\{(?=[^}]*grid-column:\s*1;)(?=[^}]*grid-row:\s*1;)(?=[^}]*width:\s*100%;)(?=[^}]*height:\s*var\(--app-nav-mobile-size\);)[^}]*\}/,
    );
    expect(shell).toMatch(
      /\.global-header,[\s\S]*\.workbench-topbar\s*\{[^}]*height:\s*var\(--app-header-size\)/,
    );
  });

  it('loads the shell after the visual skin and before page-specific panels', () => {
    const entry = read('src/client/main.tsx');
    const softGlassIndex = entry.indexOf("./styles/soft-glass.css");
    const shellIndex = entry.indexOf("./styles/app-shell.css");
    const panelIndex = entry.indexOf("./styles/workbench-panels.css");

    expect(softGlassIndex).toBeGreaterThan(-1);
    expect(shellIndex).toBeGreaterThan(softGlassIndex);
    expect(panelIndex).toBeGreaterThan(shellIndex);
  });

  it('keeps route-specific and hard-coded shell geometry out of legacy styles', () => {
    const legacy = [
      read('src/client/styles/styles.css'),
      read('src/client/styles/soft-glass.css'),
    ].join('\n');

    expect(legacy).not.toContain('.app-frame.is-workbench');
    for (const selector of ['.app-frame', '.nav-rail', '.global-header', '.workbench-topbar']) {
      for (const body of ruleBodies(legacy, selector)) {
        expect(body).not.toMatch(/(?:grid-column|grid-row|grid-template-(?:columns|rows)|(?:min-|max-)?width|(?:min-|max-)?height)\s*:/);
      }
    }
    for (const body of ruleBodies(legacy, '.workspace-panel--secondary')) {
      expect(body).not.toMatch(/grid-template-rows\s*:/);
    }
    for (const body of ruleBodies(legacy, '.workbench')) {
      expect(body).not.toMatch(/grid-template-rows\s*:/);
    }
  });
});
