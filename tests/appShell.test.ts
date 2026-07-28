import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function read(path: string) {
  return readFileSync(`${process.cwd()}/${path}`, 'utf8');
}

function ruleEntries(source: string) {
  return Array.from(source.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .map((match) => ({ selectorList: match[1], body: match[2] }));
}

function ruleBodies(source: string, selector: string) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return Array.from(source.matchAll(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 'g')))
    .map((match) => match[1]);
}

function ruleBodiesContainingSelector(source: string, target: string) {
  return ruleEntries(source)
    .filter(({ selectorList }) => selectorList.split(',').some((selector) => selector.trim() === target))
    .map(({ body }) => body);
}

const headerTopbarLayoutDeclarations = /(?:^|;)\s*(?:z-index|display|align-items|justify-content|gap|padding|overflow|grid-column|grid-row|grid-template-(?:columns|rows)|(?:min-|max-)?width|(?:min-height|height|max-height)|border(?:-(?:top|right|bottom|left))?(?:-(?:width|style))?)\s*:/;

describe('global app shell stylesheet contract', () => {
  it('defines one canonical desktop, mobile, and header geometry', () => {
    const shell = read('src/client/styles/app-shell.css');

    expect(shell).toContain('--app-nav-size: 68px;');
    expect(shell).toContain('--app-nav-mobile-size: 52px;');
    expect(shell).toContain('--app-header-size: 64px;');
    const frameBody = ruleBodies(shell, '.app-frame').join('\n');
    const desktopNavBody = ruleBodies(shell, '.app-frame > .nav-rail').join('\n');
    const workbenchBodies = ruleBodiesContainingSelector(shell, '.workbench');

    expect(frameBody).toMatch(/(?:^|;)\s*height\s*:\s*100dvh/);
    expect(frameBody).toMatch(
      /grid-template-columns:\s*minmax\(0, 1fr\) var\(--app-nav-size\)/,
    );
    expect(desktopNavBody).toMatch(
      /grid-column:\s*2;[\s\S]*grid-row:\s*1;[\s\S]*width:\s*var\(--app-nav-size\)[\s\S]*(?:^|;)\s*height\s*:\s*100dvh/,
    );
    expect(ruleBodies(shell, '.app-frame > .workspace').join('\n')).toMatch(/grid-column:\s*1/);
    expect(ruleBodies(shell, '.app-frame > .workspace').join('\n')).toMatch(/position:\s*relative/);
    const panelBody = ruleBodies(shell, '.workspace-panel').join('\n');
    const hiddenPanelBody = ruleBodies(shell, '.workspace-panel[hidden]').join('\n');
    expect(panelBody).toMatch(/position:\s*absolute/);
    expect(panelBody).toMatch(/inset:\s*0/);
    expect(hiddenPanelBody).toMatch(/display:\s*block !important/);
    expect(hiddenPanelBody).toMatch(/visibility:\s*hidden/);
    expect(hiddenPanelBody).toMatch(/pointer-events:\s*none/);
    expect(workbenchBodies).toHaveLength(1);
    expect(workbenchBodies[0]).toMatch(/(?:^|;)\s*width\s*:\s*100%;/);
    expect(workbenchBodies[0]).toMatch(/(?:^|;)\s*height\s*:\s*100%;/);
    expect(workbenchBodies[0]).toMatch(/(?:^|;)\s*min-width\s*:\s*0;/);
    expect(workbenchBodies[0]).toMatch(/(?:^|;)\s*min-height\s*:\s*0;/);
    expect(workbenchBodies[0]).toMatch(
      /grid-template-rows:\s*var\(--app-header-size\) minmax\(0, 1fr\)/,
    );
    expect(shell).toMatch(
      /@media \(max-width: 767px\)[\s\S]*grid-template-rows:\s*var\(--app-nav-mobile-size\) minmax\(0, 1fr\)/,
    );
    expect(shell).toMatch(
      /@media \(max-width: 767px\)[\s\S]*?\.app-frame > \.nav-rail\s*\{(?=[^}]*grid-column:\s*1;)(?=[^}]*grid-row:\s*1;)(?=[^}]*width:\s*100%;)(?=[^}]*(?:^|;)\s*height\s*:\s*var\(--app-nav-mobile-size\);)[^}]*\}/,
    );
    const mobileRailBody = ruleBodies(shell, '.app-frame > .nav-rail')
      .find((body) => /height\s*:\s*var\(--app-nav-mobile-size\)/.test(body)) ?? '';
    const mobileScrollerBody = ruleBodies(shell, '.nav-rail nav')
      .find((body) => /overflow-x\s*:\s*auto/.test(body)) ?? '';
    const webkitScrollbarBodies = ruleBodies(shell, '.nav-rail nav::-webkit-scrollbar');
    expect(mobileRailBody).toMatch(/(?:^|;)\s*overflow\s*:\s*hidden;/);
    expect(mobileRailBody).not.toMatch(/(?:^|;)\s*overscroll-behavior-inline\s*:/);
    expect(mobileRailBody).not.toMatch(/(?:^|;)\s*scrollbar-width\s*:/);
    expect(mobileScrollerBody).toMatch(/(?:^|;)\s*overscroll-behavior-inline\s*:\s*contain;/);
    expect(mobileScrollerBody).toMatch(/(?:^|;)\s*scrollbar-width\s*:\s*none;/);
    expect(webkitScrollbarBodies).toHaveLength(1);
    expect(webkitScrollbarBodies[0]).toMatch(/(?:^|;)\s*display\s*:\s*none;/);

    const headerBodies = ruleBodiesContainingSelector(shell, '.global-header');
    const topbarBodies = ruleBodiesContainingSelector(shell, '.workbench-topbar');
    const headerGeometry = /(?:^|;)\s*(?:min-height|height|max-height)\s*:\s*([^;]+);/g;
    expect(Array.from('line-height: 1.4;'.matchAll(headerGeometry))).toHaveLength(0);
    for (const body of [...headerBodies, ...topbarBodies]) {
      for (const match of body.matchAll(headerGeometry)) {
        expect(match[1].trim()).toBe('var(--app-header-size)');
      }
    }

    const canonicalHeaderBodies = ruleEntries(shell)
      .filter(({ selectorList }) => {
        const selectors = selectorList.split(',').map((selector) => selector.trim());
        return selectors.includes('.global-header') && selectors.includes('.workbench-topbar');
      })
      .map(({ body }) => body);
    expect(canonicalHeaderBodies).toHaveLength(1);
    expect(canonicalHeaderBodies[0]).toMatch(/(?:^|;)\s*min-height\s*:\s*var\(--app-header-size\);/);
    expect(canonicalHeaderBodies[0]).toMatch(/(?:^|;)\s*height\s*:\s*var\(--app-header-size\);/);
    expect(canonicalHeaderBodies[0]).toMatch(/(?:^|;)\s*max-height\s*:\s*var\(--app-header-size\);/);

    for (const stylesheet of ['src/client/styles/workbench-panels.css', 'src/client/styles/dialog-system.css']) {
      const postShell = read(stylesheet);
      for (const body of [
        ...ruleBodiesContainingSelector(postShell, '.global-header'),
        ...ruleBodiesContainingSelector(postShell, '.workbench-topbar'),
      ]) {
        expect(body).not.toMatch(headerTopbarLayoutDeclarations);
      }
    }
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
    expect(read('src/client/styles/workbench-layout.css')).not.toContain('.app-frame.is-workbench');
    for (const selector of ['.app-frame', '.nav-rail', '.global-header', '.workbench-topbar']) {
      for (const body of ruleBodies(legacy, selector)) {
        expect(body).not.toMatch(/(?:^|;)\s*(?:grid-column|grid-row|grid-template-(?:columns|rows)|(?:min-|max-)?width|(?:min-height|height|max-height))\s*:/);
      }
    }
    for (const body of ruleBodies(legacy, '.workspace-panel--secondary')) {
      expect(body).not.toMatch(/grid-template-rows\s*:/);
    }
    for (const body of ruleBodies(legacy, '.workbench')) {
      expect(body).not.toMatch(
        /(?:^|;)\s*(?:width|height|(?:min-|max-)?(?:width|height)|grid-template-rows)\s*:/,
      );
    }

    for (const selector of ['.global-header', '.workbench-topbar']) {
      for (const body of ruleBodies(legacy, selector)) {
        expect(body).not.toMatch(headerTopbarLayoutDeclarations);
      }
    }
  });

  it('keeps the mounted mobile canvas measurable while the mobile preview is shown', () => {
    const legacy = read('src/client/styles/styles.css');
    const reactFlowBodies = ruleBodiesContainingSelector(legacy, '.canvas-stage > .react-flow');

    expect(reactFlowBodies).not.toEqual([]);
    for (const body of reactFlowBodies) {
      expect(body).not.toMatch(/(?:^|;)\s*display\s*:\s*none;/);
    }
    expect(reactFlowBodies.some((body) => /(?:^|;)\s*visibility\s*:\s*hidden;/.test(body)))
      .toBe(true);
    expect(legacy).toMatch(
      /@media \(max-width: 767px\)[\s\S]*?\.canvas-stage > \.react-flow\s*\{[^}]*visibility:\s*hidden;[^}]*pointer-events:\s*none;/,
    );
  });
});
