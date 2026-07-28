# Global App Shell Consistency Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every primary page use one stable global navigation and header coordinate system without changing application behavior.

**Architecture:** A new `app-shell.css` becomes the only owner of application-level geometry: navigation position and size, workspace origin, primary header height, and the desktop-to-mobile axis change. `App.tsx` keeps one invariant DOM shell, while existing page and workbench styles retain only their internal layout and visual skin. Vitest locks the ownership boundary and DOM behavior; the existing Playwright Core flow measures all seven primary pages at desktop, tablet, and mobile sizes.

**Tech Stack:** React 19, TypeScript 5.8, native CSS, Vitest 4, Testing Library, Playwright Core 1.61, Vite 7

## Global Constraints

- At widths greater than or equal to `768px`, global navigation is fixed on the left at exactly `68px` wide.
- At widths below `768px`, global navigation is fixed at the top at exactly `52px` high.
- `global-header` and `workbench-topbar` are exactly `64px` high at every supported viewport.
- The global navigation bounding box must not change when switching among 首页、项目、图片工作台、素材库、审核、用量、企业管理.
- The right side is reserved for contextual tools, result details, and property editors; it must never contain primary global navigation.
- Do not change navigation order, route state, authentication, persistence, canvas interactions, uploads, Fal jobs, usage, review, or export behavior.
- Do not add dependencies or introduce a new router.
- Do not hide browser errors, delete tests, lower release gates, or use static success state.
- Keep all visible copy in Chinese and preserve the existing `aria-current="page"` contract.
- Keep `GlobalNav` before `Workspace` in DOM and visual order; focus rings must remain inside the navigation safe area.
- Do not animate shell position or size; preserve the existing reduced-motion behavior for control feedback.
- Use TDD, keep each commit scoped, and preserve user-owned changes outside this clean worktree.

---

## File Structure

### New files

- `src/client/styles/app-shell.css`: sole owner of global navigation, workspace, primary header, responsive axis, shell overflow, and shell z-index geometry.
- `tests/appShell.test.ts`: static ownership and stylesheet-order contract tests.

### Modified files

- `src/client/App.tsx`: remove route-dependent classes from the outer application shell while preserving the current render and navigation state flow.
- `src/client/main.tsx`: import `app-shell.css` after visual skin rules and before page-specific panel rules.
- `src/client/styles/styles.css`: remove legacy application-shell geometry while retaining non-shell component rules.
- `src/client/styles/soft-glass.css`: remove reverse-grid workbench rules and all competing shell dimensions while retaining colors, shadows, and internal workbench styling.
- `tests/app.test.tsx`: verify one `AppFrame` and one `GlobalNav` survive every primary-page switch without route-specific shell classes.
- `scripts/image-mvp-e2e.mjs`: add seven-route desktop/tablet/mobile geometry assertions and stable screenshot capture.
- `docs/acceptance/图片工作台MVP发布前收口_2026-07-23.md`: append the global-shell acceptance evidence and real gate outcomes.

### Generated acceptance evidence

- `docs/acceptance/evidence/app-shell-secondary-desktop-2026-07-23.png`
- `docs/acceptance/evidence/app-shell-workbench-desktop-2026-07-23.png`
- `docs/acceptance/evidence/app-shell-workbench-tablet-2026-07-23.png`
- `docs/acceptance/evidence/app-shell-secondary-mobile-2026-07-23.png`
- `docs/acceptance/evidence/app-shell-workbench-mobile-2026-07-23.png`
- `docs/acceptance/evidence/app-shell-workbench-panel-desktop-2026-07-23.png`

---

### Task 1: Lock the Global Shell Contract in Tests

**Files:**
- Create: `tests/appShell.test.ts`
- Modify: `tests/app.test.tsx:211-217`

**Interfaces:**
- Consumes: existing `.app-frame`, `.nav-rail`, `.workspace`, `.global-header`, `.workbench-topbar`, and `GlobalNav` accessible labels.
- Produces: failing contracts for canonical CSS tokens, stylesheet ownership, import order, invariant DOM identity, and route-independent shell classes.

- [ ] **Step 1: Create the static CSS ownership test**

Create `tests/appShell.test.ts` with the complete contract below:

```ts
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
    expect(ruleBodies(shell, '.app-frame').join('\n')).toMatch(
      /grid-template-columns:\s*var\(--app-nav-size\) minmax\(0, 1fr\)/,
    );
    expect(ruleBodies(shell, '.app-frame > .nav-rail').join('\n')).toMatch(
      /grid-column:\s*1;[\s\S]*width:\s*var\(--app-nav-size\)/,
    );
    expect(ruleBodies(shell, '.app-frame > .workspace').join('\n')).toMatch(/grid-column:\s*2/);
    expect(shell).toMatch(
      /@media \(max-width: 767px\)[\s\S]*grid-template-rows:\s*var\(--app-nav-mobile-size\) minmax\(0, 1fr\)/,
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
```

- [ ] **Step 2: Add the invariant App DOM test**

Add this test immediately after `默认打开节点画布，并提供中文全局导航` in `tests/app.test.tsx`:

```tsx
  it('所有一级页面共享同一个全局导航和应用骨架', async () => {
    await renderApp();
    const frame = document.querySelector<HTMLElement>('.app-frame');
    const nav = screen.getByRole('navigation', { name: '主导航' }).closest('.nav-rail');
    expect(frame).toBeTruthy();
    expect(nav).toBeTruthy();
    expect(frame).not.toHaveClass('is-workbench');
    expect(frame?.firstElementChild).toBe(nav);

    for (const label of ['首页', '项目', '素材库', '审核', '用量', '企业管理', '图片工作台']) {
      fireEvent.click(screen.getByRole('button', { name: label }));
      await waitFor(() => {
        expect(screen.getByRole('button', { name: label })).toHaveAttribute('aria-current', 'page');
      });
      expect(document.querySelector('.app-frame')).toBe(frame);
      expect(screen.getByRole('navigation', { name: '主导航' }).closest('.nav-rail')).toBe(nav);
      expect(frame).not.toHaveClass('is-workbench');
    }
  });
```

- [ ] **Step 3: Run the focused tests and verify RED**

Run:

```bash
npm test -- tests/appShell.test.ts tests/app.test.tsx
```

Expected: FAIL because `app-shell.css` is absent and the current `AppFrame` receives `is-workbench` on the image workbench route.

- [ ] **Step 4: Commit the failing contract tests**

```bash
git add tests/appShell.test.ts tests/app.test.tsx
git commit -m "test: lock global app shell contract"
```

---

### Task 2: Implement the Canonical App Shell and Remove Competing Geometry

**Files:**
- Create: `src/client/styles/app-shell.css`
- Modify: `src/client/App.tsx:125-171`
- Modify: `src/client/main.tsx:7-11`
- Modify: `src/client/styles/styles.css:95-224,597-624,3611-3703,3756-3765`
- Modify: `src/client/styles/soft-glass.css:49-139,724-741,1743-1784,1806-1814,3002-3031,3033-3045,3409-3425,3850-3866,3889-3894,3910-3928,4795-4809`
- Test: `tests/appShell.test.ts`
- Test: `tests/app.test.tsx`

**Interfaces:**
- Produces: CSS tokens `--app-nav-size`, `--app-nav-mobile-size`, `--app-header-size`, and `--app-shell-border`; invariant `className="app-frame"` and `className="workspace"`.
- Consumes: existing `GlobalNav`, `Workbench`, and `SecondaryView` DOM without changing their props or business callbacks.

- [ ] **Step 1: Make the outer DOM route-independent**

Replace the two route-dependent class expressions in `src/client/App.tsx` with the invariant shell below. Keep all children and callbacks unchanged:

```tsx
  return (
    <div className="app-frame">
      <GlobalNav
        activeNav={activeNav}
        authSession={auth.session}
        onLogout={auth.logout}
        onNavigate={(nextNav) => {
          if (nextNav !== 'studio') setSecondaryRequested(true);
          setActiveNav(nextNav);
        }}
        state={state}
      />
      <div className="workspace">
        <div className="workspace-panel workspace-panel--workbench" hidden={activeNav !== 'studio'}>
          <Suspense fallback={<WorkbenchFallback />}>
            <Workbench
              actorId={auth.session.status === 'authenticated' ? auth.session.user.id : 'Mika Tanaka'}
              onReloadState={retryLoad}
              onRetrySave={retrySave}
              saveStatus={saveStatus}
              state={state}
              setState={setState}
            />
          </Suspense>
        </div>
        <div className="workspace-panel workspace-panel--secondary" hidden={activeNav === 'studio'}>
          {secondaryRequested && (
            <Suspense fallback={<SecondaryViewFallback />}>
              <SecondaryView
                activeNav={activeNav}
                activeProject={activeProject}
                activeProjectId={projectScope}
                authSession={auth.session}
                onOpenProject={(project) => {
                  onOpenProject(project);
                  setActiveNav('studio');
                }}
                onReloadState={retryLoad}
                onRetrySave={retrySave}
                saveStatus={saveStatus}
                setState={setState}
                state={state}
              />
            </Suspense>
          )}
        </div>
      </div>
    </div>
  );
```

- [ ] **Step 2: Create the canonical stylesheet**

Create `src/client/styles/app-shell.css` with the complete shell geometry:

```css
:root {
  --app-nav-size: 68px;
  --app-nav-mobile-size: 52px;
  --app-header-size: 64px;
  --app-shell-border: 1px;
}

.app-frame {
  width: 100%;
  height: 100dvh;
  display: grid;
  grid-template-columns: var(--app-nav-size) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  overflow: hidden;
}

.app-frame > .nav-rail {
  z-index: 50;
  grid-column: 1;
  grid-row: 1;
  width: var(--app-nav-size);
  height: 100dvh;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  padding: 10px;
  overflow: hidden;
  border-right: var(--app-shell-border) solid var(--stroke-subtle);
  border-left: 0;
  border-bottom: 0;
}

.nav-rail nav {
  width: 100%;
  display: grid;
  justify-items: center;
  gap: var(--space-1);
}

.nav-rail nav button {
  position: relative;
  width: 46px;
  height: 46px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  background: transparent;
}

.nav-rail nav button::before {
  content: "";
  position: absolute;
  top: 10px;
  right: auto;
  bottom: 10px;
  left: -11px;
  width: 2px;
  height: auto;
}

.app-frame > .workspace {
  grid-column: 2;
  grid-row: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.workspace-panel {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
}

.workspace-panel[hidden] {
  display: none !important;
}

.workspace-panel--secondary {
  display: grid;
  grid-template-rows: var(--app-header-size) minmax(0, 1fr);
}

.global-header,
.workbench-topbar {
  height: var(--app-header-size);
  min-height: var(--app-header-size);
  max-height: var(--app-header-size);
  border-bottom-width: var(--app-shell-border);
  border-bottom-style: solid;
  border-bottom-color: var(--stroke-subtle);
}

.global-header {
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-5);
  padding: 0 var(--space-6);
  overflow: hidden;
}

.workbench,
.workbench.is-rail-collapsed {
  grid-template-rows: var(--app-header-size) minmax(0, 1fr);
}

.workbench-topbar {
  z-index: 40;
  grid-column: 1 / -1;
  grid-row: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  padding: 0 var(--space-5);
  overflow: hidden;
}

@media (max-width: 767px) {
  .app-frame {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: var(--app-nav-mobile-size) minmax(0, 1fr);
  }

  .app-frame > .nav-rail {
    grid-column: 1;
    grid-row: 1;
    width: 100%;
    height: var(--app-nav-mobile-size);
    display: block;
    padding: 4px 10px;
    overflow: hidden;
    overscroll-behavior-inline: contain;
    border-right: 0;
    border-bottom: var(--app-shell-border) solid var(--stroke-subtle);
    scrollbar-width: none;
  }

  .nav-rail nav::-webkit-scrollbar {
    display: none;
  }

  .brand-mark,
  .tenant-block {
    display: none;
  }

  .nav-rail nav {
    width: 100%;
    height: 44px;
    display: grid;
    grid-template-columns: none;
    grid-auto-flow: column;
    grid-auto-columns: minmax(44px, 1fr);
    gap: var(--space-1);
    overflow-x: auto;
    overflow-y: hidden;
  }

  .nav-rail nav button {
    width: 44px;
    height: 44px;
    justify-self: center;
  }

  .nav-rail nav button::before {
    top: auto;
    right: 10px;
    bottom: 0;
    left: 10px;
    width: auto;
    height: 2px;
  }

  .app-frame > .workspace {
    grid-column: 1;
    grid-row: 2;
  }

  .global-header {
    padding: 0 var(--space-4);
  }

  .workbench-topbar {
    padding: 0 var(--space-3);
  }
}

@media (prefers-reduced-motion: reduce) {
  .nav-rail nav button::before {
    transition: none;
  }
}
```

- [ ] **Step 3: Import the canonical stylesheet in the ownership order**

Change the style imports in `src/client/main.tsx` to exactly:

```tsx
import './styles/styles.css';
import './styles/design-tokens.css';
import './styles/soft-glass.css';
import './styles/app-shell.css';
import './styles/workbench-panels.css';
import './styles/dialog-system.css';
```

- [ ] **Step 4: Remove legacy shell geometry instead of overriding it**

Apply these exact ownership changes:

1. In `styles.css`, remove the `.app-frame`, `.nav-rail`, `.nav-rail nav`, `.nav-rail nav button`, `.nav-rail nav button::before`, `.workspace`, `.workspace-panel`, `.workspace-panel[hidden]`, `.workspace-panel--secondary`, and `.global-header` geometry blocks now represented in `app-shell.css`. Retain the existing `brand-mark`, active/hover color, header typography, page content, and business-component rules.
2. In `styles.css`, remove `height`, `grid-row`, `grid-column`, and `grid-template-rows` declarations from every `.workbench-topbar`, `.workbench`, and `.workspace-panel--secondary` rule. Retain workbench columns and internal responsive behavior.
3. In `soft-glass.css`, delete the complete `.app-frame.is-workbench` block family at lines 3004-3031 and its mobile duplicate at lines 3410-3425.
4. In `soft-glass.css`, remove shell geometry from exact `.app-frame`, `.nav-rail`, `.global-header`, `.workbench-topbar`, and `.workbench` rules. Keep only visual properties such as color, background, shadow, blur, typography, and non-geometric transitions.
5. In `soft-glass.css`, remove mobile shell geometry at lines 1744-1779 and 4796-4809. The canonical mobile block in `app-shell.css` replaces it.

After cleanup, the surviving visual-skin rules must have this shape:

```css
.app-frame {
  color: var(--text-primary);
  background: var(--canvas-0);
}

.nav-rail {
  background: var(--surface-chrome);
  box-shadow: var(--highlight-inset);
  backdrop-filter: blur(var(--blur-chrome)) saturate(115%);
}

.global-header {
  background: var(--surface-chrome);
  box-shadow: var(--highlight-inset);
  backdrop-filter: blur(var(--blur-chrome)) saturate(115%);
}

.workbench-topbar {
  background:
    linear-gradient(180deg, rgb(255 255 255 / 9%), rgb(255 255 255 / 3%)),
    rgb(13 16 22 / 74%);
  box-shadow: var(--highlight-inset), 0 12px 32px rgb(0 0 0 / 20%);
  backdrop-filter: blur(28px) saturate(132%);
}
```

- [ ] **Step 5: Run focused tests and verify GREEN**

Run:

```bash
npm test -- tests/appShell.test.ts tests/app.test.tsx
```

Expected: PASS. The static test finds only canonical dimensions in `app-shell.css`, and the App test preserves one frame and nav instance across all seven pages.

- [ ] **Step 6: Run type and lint checks for the implementation**

Run:

```bash
npm run typecheck
npm run lint
```

Expected: both commands exit `0` with no TypeScript or ESLint warnings.

- [ ] **Step 7: Commit the implementation**

```bash
git add src/client/App.tsx src/client/main.tsx src/client/styles/app-shell.css src/client/styles/styles.css src/client/styles/soft-glass.css
git commit -m "fix: unify global app shell geometry"
```

---

### Task 3: Add Cross-Page Browser Geometry and Screenshot Acceptance

**Files:**
- Modify: `scripts/image-mvp-e2e.mjs:24-236`
- Modify: `scripts/image-mvp-e2e.mjs:238-405`
- Generate: `docs/acceptance/evidence/app-shell-*-2026-07-23.png`

**Interfaces:**
- Consumes: Playwright `page`, the seven existing navigation accessible names, canonical shell selectors, and `captureEvidence`.
- Produces: `assertAppShellAcrossRoutes(page, viewport, mode)` and hard failures for navigation movement, wrong dimensions, header mismatch, indicator orientation, unsafe focus bounds, overlap, browser errors, and page-level overflow.

- [ ] **Step 1: Make browser errors fail the E2E run**

Replace the existing one-line `pageerror` listener immediately after `browser.newPage` with:

```js
  const browserErrors = [];
  page.on('pageerror', (error) => {
    browserErrors.push(`pageerror: ${error.message}`);
  });
  page.on('console', (message) => {
    if (message.type() === 'error') browserErrors.push(`console: ${message.text()}`);
  });
```

Immediately before the final `process.stdout.write(JSON.stringify(...))`, add:

```js
  if (browserErrors.length > 0) {
    throw new Error(`浏览器错误未清零：${browserErrors.join(' | ')}`);
  }
```

- [ ] **Step 2: Add the route matrix and geometry helper**

Insert this helper before `exerciseToolPanelMatrix` in `scripts/image-mvp-e2e.mjs`:

```js
const appShellRoutes = ['首页', '项目', '素材库', '审核', '用量', '企业管理', '图片工作台'];

async function assertAppShellAcrossRoutes(page, viewport, mode) {
  await page.setViewportSize(viewport);
  let baselineNav;

  for (const label of appShellRoutes) {
    await page.getByRole('button', { name: label, exact: true }).click();
    if (label === '图片工作台') {
      await page.getByLabel('节点画布').waitFor();
    } else {
      await page.waitForFunction((expected) => (
        globalThis.document.querySelector('.global-header h1')?.textContent?.trim() === expected
      ), label);
    }

    const metrics = await page.evaluate(() => {
      const frame = globalThis.document.querySelector('.app-frame');
      const nav = globalThis.document.querySelector('.app-frame > .nav-rail');
      const workspace = globalThis.document.querySelector('.app-frame > .workspace');
      const activePanel = Array.from(globalThis.document.querySelectorAll('.workspace-panel'))
        .find((element) => !element.hidden);
      const header = activePanel?.querySelector('.global-header, .workbench-topbar');
      const content = activePanel?.querySelector('.page-surface, .canvas-stage');
      const active = nav?.querySelector('button[aria-current="page"]');
      if (!frame || !nav || !workspace || !header || !content || !active) return null;
      const toRect = (element) => {
        const rect = element.getBoundingClientRect();
        return {
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          left: rect.left,
          width: rect.width,
          height: rect.height,
        };
      };
      const indicator = globalThis.getComputedStyle(active, '::before');
      const navRect = nav.getBoundingClientRect();
      const navHit = globalThis.document.elementFromPoint(
        navRect.left + navRect.width / 2,
        navRect.top + navRect.height / 2,
      );
      return {
        frameClass: frame.className,
        nav: toRect(nav),
        workspace: toRect(workspace),
        header: toRect(header),
        content: toRect(content),
        active: toRect(active),
        indicator: {
          width: Number.parseFloat(indicator.width),
          height: Number.parseFloat(indicator.height),
        },
        viewport: { width: globalThis.innerWidth, height: globalThis.innerHeight },
        documentWidth: globalThis.document.documentElement.scrollWidth,
        navOwnsTopLayer: Boolean(navHit && nav.contains(navHit)),
      };
    });

    if (!metrics) throw new Error(`${mode}/${label}: 缺少 App Shell 几何元素`);
    if (metrics.frameClass !== 'app-frame') {
      throw new Error(`${mode}/${label}: AppFrame 含页面专属类 ${metrics.frameClass}`);
    }
    if (Math.abs(metrics.header.height - 64) > 1) {
      throw new Error(`${mode}/${label}: 一级页头不是 64px，实际 ${metrics.header.height}px`);
    }
    if (metrics.documentWidth > metrics.viewport.width + 1) {
      throw new Error(`${mode}/${label}: 页面横向溢出`);
    }
    if (metrics.header.bottom > metrics.content.top + 1) {
      throw new Error(`${mode}/${label}: 一级页头覆盖正文或画布`);
    }
    if (!metrics.navOwnsTopLayer) {
      throw new Error(`${mode}/${label}: 页面内容或画布节点覆盖全局导航`);
    }

    const mobile = viewport.width < 768;
    const minimumTarget = mobile ? 44 : 40;
    if (metrics.active.width < minimumTarget || metrics.active.height < minimumTarget) {
      throw new Error(`${mode}/${label}: 导航点击区小于 ${minimumTarget}px`);
    }
    if (
      metrics.active.left < metrics.nav.left + 2
      || metrics.active.right > metrics.nav.right - 2
      || metrics.active.top < metrics.nav.top + 2
      || metrics.active.bottom > metrics.nav.bottom - 2
    ) {
      throw new Error(`${mode}/${label}: 导航焦点安全区会被裁切`);
    }
    if (mobile) {
      if (Math.abs(metrics.nav.top) > 1 || Math.abs(metrics.nav.left) > 1) {
        throw new Error(`${mode}/${label}: 移动导航未固定在左上角`);
      }
      if (Math.abs(metrics.nav.width - viewport.width) > 1 || Math.abs(metrics.nav.height - 52) > 1) {
        throw new Error(`${mode}/${label}: 移动导航尺寸不是 ${viewport.width}x52`);
      }
      if (Math.abs(metrics.workspace.top - 52) > 1 || metrics.nav.bottom > metrics.workspace.top + 1) {
        throw new Error(`${mode}/${label}: 移动工作区起点或导航边界错误`);
      }
      if (Math.abs(metrics.indicator.height - 2) > 1 || metrics.indicator.width < 20) {
        throw new Error(`${mode}/${label}: 移动激活指示器未固定在底边`);
      }
    } else {
      if (Math.abs(metrics.nav.top) > 1 || Math.abs(metrics.nav.left) > 1) {
        throw new Error(`${mode}/${label}: 桌面导航未固定在左上角`);
      }
      if (Math.abs(metrics.nav.width - 68) > 1 || Math.abs(metrics.nav.height - viewport.height) > 1) {
        throw new Error(`${mode}/${label}: 桌面导航尺寸不是 68x${viewport.height}`);
      }
      if (Math.abs(metrics.workspace.left - 68) > 1 || metrics.nav.right > metrics.workspace.left + 1) {
        throw new Error(`${mode}/${label}: 桌面工作区起点或导航边界错误`);
      }
      if (Math.abs(metrics.indicator.width - 2) > 1 || metrics.indicator.height < 20) {
        throw new Error(`${mode}/${label}: 桌面激活指示器未固定在左边`);
      }
    }

    if (!baselineNav) {
      baselineNav = metrics.nav;
    } else {
      for (const key of ['top', 'right', 'bottom', 'left', 'width', 'height']) {
        if (Math.abs(metrics.nav[key] - baselineNav[key]) > 1) {
          throw new Error(`${mode}/${label}: 页面切换导致导航 ${key} 改变`);
        }
      }
    }

    const screenshotName = ({
      'desktop/首页': 'app-shell-secondary-desktop-2026-07-23.png',
      'desktop/图片工作台': 'app-shell-workbench-desktop-2026-07-23.png',
      'tablet/图片工作台': 'app-shell-workbench-tablet-2026-07-23.png',
      'mobile/首页': 'app-shell-secondary-mobile-2026-07-23.png',
      'mobile/图片工作台': 'app-shell-workbench-mobile-2026-07-23.png',
    })[`${mode}/${label}`];
    if (captureEvidence && screenshotName) {
      await page.screenshot({ path: join(evidenceDirectory, screenshotName), fullPage: true });
    }
  }
}
```

- [ ] **Step 3: Execute the route matrix before the existing core flow**

Immediately after login and `await page.getByLabel('节点画布').waitFor();`, insert:

```js
  log('app-shell-desktop-matrix');
  await assertAppShellAcrossRoutes(page, { width: 1440, height: 960 }, 'desktop');
  log('app-shell-tablet-matrix');
  await assertAppShellAcrossRoutes(page, { width: 1024, height: 768 }, 'tablet');
  log('app-shell-mobile-matrix');
  await assertAppShellAcrossRoutes(page, { width: 390, height: 844 }, 'mobile');
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.getByRole('button', { name: '图片工作台', exact: true }).click();
  await page.getByLabel('节点画布').waitFor();
```

This returns the script to its original desktop workbench precondition before project creation.

- [ ] **Step 4: Capture the open contextual-panel shell state**

In the existing `submit-first-job` section, after the source-node/panel non-overlap assertion and before clicking `开始生成`, add:

```js
  const openPanelShell = await page.evaluate(() => {
    const nav = globalThis.document.querySelector('.app-frame > .nav-rail');
    const workspace = globalThis.document.querySelector('.app-frame > .workspace');
    if (!nav || !workspace) return null;
    const navRect = nav.getBoundingClientRect();
    const workspaceRect = workspace.getBoundingClientRect();
    return {
      navLeft: navRect.left,
      navWidth: navRect.width,
      workspaceLeft: workspaceRect.left,
    };
  });
  if (
    !openPanelShell
    || Math.abs(openPanelShell.navLeft) > 1
    || Math.abs(openPanelShell.navWidth - 68) > 1
    || Math.abs(openPanelShell.workspaceLeft - 68) > 1
  ) {
    throw new Error('右侧编辑面板打开后移动了全局 App Shell');
  }
  if (captureEvidence) {
    await page.screenshot({
      path: join(evidenceDirectory, 'app-shell-workbench-panel-desktop-2026-07-23.png'),
      fullPage: true,
    });
  }
```

- [ ] **Step 5: Build and run the browser acceptance without screenshots**

Run:

```bash
npm run build
npm run e2e:image-mvp
```

Expected: both commands exit `0`; E2E prints the three new `app-shell-*-matrix` steps and ends with JSON containing `"status":"pass"`, `"falSubmissions":2`, and `"generatedResults":2`.

- [ ] **Step 6: Capture and inspect the six acceptance screenshots**

Run:

```bash
CONTENT_STUDIO_E2E_SCREENSHOTS=1 npm run e2e:image-mvp
```

Expected: exit `0` and all six `app-shell-*.png` files exist. Inspect every image at original resolution and verify the global navigation remains left on desktop/tablet, top on mobile, images stay inside the workspace, headers do not overlap, and the right tool panel does not move the global navigation.

- [ ] **Step 7: Commit browser acceptance and evidence**

```bash
git add scripts/image-mvp-e2e.mjs docs/acceptance/evidence/app-shell-*.png
git commit -m "test: add global app shell browser acceptance"
```

---

### Task 4: Run Release Gates, Record Evidence, and Review the Diff

**Files:**
- Modify: `docs/acceptance/图片工作台MVP发布前收口_2026-07-23.md`

**Interfaces:**
- Consumes: the completed implementation, targeted tests, browser screenshots, repository scripts, and real release-gate output.
- Produces: a truthful acceptance addendum and a final review with no hidden failures.

- [ ] **Step 1: Run all code-owned quality gates**

Run each command independently:

```bash
npm run repo:check
npm run typecheck
npm run lint
npm test
npm run build
npm run e2e:image-mvp
```

Expected: every command exits `0`. Do not continue to documentation if a code-owned gate fails; fix the implementation and rerun the failing command first.

- [ ] **Step 2: Run the hard release and acceptance commands without report-only flags**

Run:

```bash
npm run release:preflight
npm run acceptance
```

Expected: both commands execute fully. A non-zero result caused by real external credentials, email relay, billing access, or deployment environment remains a reported release blocker; it is not converted to pass and is not bypassed with a report-only command.

- [ ] **Step 3: Append the shell acceptance addendum**

Append this section to `docs/acceptance/图片工作台MVP发布前收口_2026-07-23.md`. In the final two bullets, preserve the actual hard-gate conclusion and list every emitted blocking code verbatim when a gate is non-zero:

```markdown
## 全局 App Shell 一致性补充验收

- 首页、项目、图片工作台、素材库、审核、用量和企业管理共用同一个 `GlobalNav` 与 `AppFrame`，页面切换不再移动导航。
- 1440x960 与 1024x768 使用 68px 左侧导航；390x844 使用 52px 顶部导航；所有一级页头统一为 64px。
- 工作台右侧编辑面板只改变画布可用宽度，不改变全局导航或工作区左边界。
- `tests/appShell.test.ts` 验证单一 CSS 所有权与导入顺序，`tests/app.test.tsx` 验证跨页面 DOM 身份和 `aria-current`。
- `scripts/image-mvp-e2e.mjs` 对 7 个一级页面执行桌面、平板、移动端包围盒、激活指示器、重叠和横向溢出检查。
- 截图证据：`app-shell-secondary-desktop-2026-07-23.png`、`app-shell-workbench-desktop-2026-07-23.png`、`app-shell-workbench-tablet-2026-07-23.png`、`app-shell-secondary-mobile-2026-07-23.png`、`app-shell-workbench-mobile-2026-07-23.png`、`app-shell-workbench-panel-desktop-2026-07-23.png`。
- `repo:check`、`typecheck`、`lint`、`test`、`build` 和 `e2e:image-mvp` 已执行并通过。
- `release:preflight` 与 `acceptance` 已使用硬门禁命令执行；其结论和外部环境阻塞码保持真实，未使用 report-only 结果替代发布结论。
```

- [ ] **Step 4: Perform the final source and behavior review**

Run:

```bash
git diff --check origin/main...HEAD
git diff --stat origin/main...HEAD
rg -n "app-frame\.is-workbench|grid-template-columns: minmax\(0, 1fr\) 52px" src/client
rg -n -- "--app-nav-size|--app-nav-mobile-size|--app-header-size" src/client/styles
```

Expected:

- `git diff --check` emits no output.
- The forbidden reverse-grid search emits no output.
- The token search reports definitions and uses only in `app-shell.css`.
- The diff contains no server, worker, shared-domain, upload, Fal, review, usage, or persistence behavior changes.

- [ ] **Step 5: Commit the acceptance record**

```bash
git add docs/acceptance/图片工作台MVP发布前收口_2026-07-23.md
git commit -m "docs: record global app shell acceptance"
```

- [ ] **Step 6: Verify the branch is clean and summarize real risk**

Run:

```bash
git status --short --branch
git log --oneline --decorate -6
```

Expected: no modified or untracked files remain. The final user report must separate code-owned test results from external release blockers and must explicitly state that the upload/import/node-entry flow remains queued for its separate design phase.
