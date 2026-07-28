import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const chromeExecutable = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const evidenceDirectory = fileURLToPath(new URL('../docs/acceptance/evidence/', import.meta.url));
const captureEvidence = process.env.CONTENT_STUDIO_E2E_SCREENSHOTS === '1';
const appShellRoutes = ['首页', '项目', '素材库', '审核', '用量', '企业管理', '图片工作台'];
const sourceImage = await readFile(fileURLToPath(
  new URL('../public/demo-assets/demo-product-source.png', import.meta.url),
));
let activeStep = 'startup';
const resultImage = await readFile(fileURLToPath(
  new URL('../public/demo-assets/demo-product-emerald.png', import.meta.url),
));

const server = createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    const requested = pathname === '/' ? 'index.html' : pathname.slice(1);
    const safePath = normalize(requested).replace(/^(\.\.(\/|\\|$))+/, '');
    const filePath = join(root, safePath);
    const body = await readFile(filePath).catch(() => readFile(join(root, 'index.html')));
    response.statusCode = 200;
    response.setHeader('content-type', mimeType(filePath));
    response.end(body);
  } catch (error) {
    response.statusCode = 500;
    response.end(error instanceof Error ? error.message : 'server error');
  }
});

await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
const address = server.address();
if (!address || typeof address === 'string') throw new Error('E2E_SERVER_ADDRESS_INVALID');
const origin = `http://127.0.0.1:${address.port}`;

let browser;
try {
  log('launch-browser');
  browser = await chromium.launch({ executablePath: chromeExecutable, headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const browserErrors = [];
  const httpFailures = [];
  const requestFailures = [];
  const resourceConsoleFailures = [];
  const requestSteps = new WeakMap();
  page.on('request', (request) => {
    requestSteps.set(request, activeStep);
  });
  page.on('pageerror', (error) => {
    browserErrors.push(`${activeStep} pageerror: ${error.message}`);
  });
  page.on('response', (response) => {
    if (response.status() < 400) return;
    const request = response.request();
    httpFailures.push({
      method: request.method(),
      pathname: new URL(response.url()).pathname,
      status: response.status(),
      step: requestSteps.get(request) ?? activeStep,
    });
  });
  page.on('requestfailed', (request) => {
    requestFailures.push(
      `${requestSteps.get(request) ?? activeStep} ${request.method()} ${new URL(request.url()).pathname}: ${request.failure()?.errorText ?? 'unknown'}`,
    );
  });
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const location = message.location();
    const resourceStatus = message.text().match(
      /^Failed to load resource: the server responded with a status of (\d+)/,
    );
    if (resourceStatus) {
      const pathname = safePathname(location.url);
      resourceConsoleFailures.push({ pathname, status: Number(resourceStatus[1]) });
      return;
    }
    browserErrors.push(
      `${activeStep} console: ${message.text()}${location.url ? ` @ ${location.url}` : ''}`,
    );
  });
  const api = createStatefulApi();
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/')) {
      await api.handle(route, url.pathname);
      return;
    }
    if (url.pathname === '/e2e-source.png' || url.pathname === '/e2e-result.png') {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: url.pathname === '/e2e-source.png' ? sourceImage : resultImage,
      });
      return;
    }
    await route.continue();
  });

  log('login');
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('邮箱').fill('creator@e2e.test');
  await page.getByLabel('密码').fill('E2E-only-password');
  await page.getByRole('button', { name: '继续' }).click();
  await page.getByLabel('节点画布').waitFor();

  log('app-shell-desktop-matrix');
  await assertAppShellAcrossRoutes(page, { width: 1440, height: 900 }, 'desktop');
  log('app-shell-wide-matrix');
  await assertAppShellAcrossRoutes(page, { width: 1920, height: 1080 }, 'wide');
  log('app-shell-tablet-matrix');
  await assertAppShellAcrossRoutes(page, { width: 1024, height: 768 }, 'tablet');
  log('app-shell-mobile-matrix');
  await assertAppShellAcrossRoutes(page, { width: 390, height: 844 }, 'mobile');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: '图片工作台', exact: true }).click();
  await page.getByLabel('节点画布').waitFor();

  log('create-project');
  await page.getByRole('button', { name: '项目' }).click();
  await page.getByRole('button', { name: '新建项目' }).click();
  const projectDialog = page.getByRole('dialog', { name: '新建项目' });
  await projectDialog.getByLabel('项目名称').fill('图片 MVP E2E');
  await projectDialog.getByRole('button', { name: '创建项目' }).click();
  await page.getByText('图片 MVP E2E', { exact: true }).waitFor();

  log('upload-to-canvas');
  await page.getByRole('button', { name: '上传图片素材' }).click();
  const uploadDialog = page.getByRole('dialog', { name: '上传素材' });
  await assertOrdinaryDialogGeometry(uploadDialog, '上传素材');
  if (captureEvidence) {
    await page.screenshot({
      path: join(evidenceDirectory, 'image-mvp-modal-upload-desktop-2026-07-23.png'),
      fullPage: true,
    });
  }
  await uploadDialog.getByLabel('商品名称').fill('E2E 商品图');
  await uploadDialog.getByLabel('SKU 编码').fill('E2E-SKU-001');
  await uploadDialog.getByLabel('素材图片').setInputFiles({
    name: 'e2e-source.png',
    mimeType: 'image/png',
    buffer: sourceImage,
  });
  await uploadDialog.getByRole('button', { name: '确认上传并添加到画布' }).click();
  await page.getByRole('status', { name: '画布操作反馈' })
    .filter({ hasText: '已上传并添加到画布' }).waitFor();

  log('selected-node-media-geometry');
  await assertSelectedNodeMediaGeometry(page, 'E2E 商品图');

  log('tool-panel-geometry');
  await exerciseToolPanelMatrix(page);

  log('submit-first-job');
  await page.getByRole('button', { name: '生成' }).click();
  const generatePanel = page.getByRole('dialog', { name: '生成参数' });
  await generatePanel.getByLabel('创作描述').fill('干净的白色电商主图');
  await generatePanel.getByRole('button', { name: '1', exact: true }).click();
  await page.waitForFunction(() => {
    const panel = globalThis.document.querySelector('[aria-label="生成参数"]');
    const buttons = Array.from(panel?.querySelectorAll('button') ?? []);
    return buttons.some((button) => (
      button.textContent?.trim() === '1' && button.getAttribute('aria-pressed') === 'true'
    )) && buttons.every((button) => (
      button.textContent?.trim() !== '4' || button.getAttribute('aria-pressed') === 'false'
    ));
  });
  await page.waitForFunction(() => {
    const panel = globalThis.document.querySelector('[aria-label="生成参数"]');
    const buttons = Array.from(panel?.querySelectorAll('button') ?? []);
    const one = buttons.find((button) => button.textContent?.trim() === '1');
    const four = buttons.find((button) => button.textContent?.trim() === '4');
    if (!one || !four) return false;
    const selectedStyle = globalThis.getComputedStyle(one);
    const unselectedStyle = globalThis.getComputedStyle(four);
    return selectedStyle.backgroundColor !== unselectedStyle.backgroundColor
      && selectedStyle.color !== unselectedStyle.color;
  });
  await page.waitForFunction(() => {
    const panel = globalThis.document.querySelector('[aria-label="生成参数"]');
    const sourceNode = Array.from(globalThis.document.querySelectorAll('.react-flow__node'))
      .find((node) => node.querySelector('img[alt="E2E 商品图"]'));
    if (!panel || !sourceNode) return false;
    return sourceNode.getBoundingClientRect().right <= panel.getBoundingClientRect().left - 12;
  });
  const openPanelShell = await page.evaluate(() => {
    const nav = globalThis.document.querySelector('.app-frame > .nav-rail');
    const workspace = globalThis.document.querySelector('.app-frame > .workspace');
    if (!nav || !workspace) return null;
    const navRect = nav.getBoundingClientRect();
    const workspaceRect = workspace.getBoundingClientRect();
    return {
      navLeft: navRect.left,
      navRight: navRect.right,
      navWidth: navRect.width,
      workspaceLeft: workspaceRect.left,
      workspaceRight: workspaceRect.right,
      viewportWidth: globalThis.innerWidth,
    };
  });
  if (
    !openPanelShell
    || Math.abs(openPanelShell.navRight - openPanelShell.viewportWidth) > 1
    || Math.abs(openPanelShell.navWidth - 68) > 1
    || Math.abs(openPanelShell.workspaceLeft) > 1
    || Math.abs(openPanelShell.workspaceRight - openPanelShell.navLeft) > 1
  ) {
    throw new Error('右侧编辑面板打开后移动了全局 App Shell');
  }
  if (captureEvidence) {
    await page.screenshot({
      path: join(evidenceDirectory, 'app-shell-workbench-panel-desktop-2026-07-23.png'),
      fullPage: true,
    });
  }
  if (captureEvidence) {
    await page.screenshot({
      path: join(evidenceDirectory, 'image-mvp-panel-generate-prompt-2026-07-23.png'),
      fullPage: true,
    });
  }
  await generatePanel.getByRole('button', { name: '开始生成' }).click();
  await waitFor(() => api.submitCount === 1 && api.hasRecoverableJob(), 8_000);

  log('refresh-recovery');
  await page.reload({ waitUntil: 'domcontentloaded' });
  api.allowCompletion = true;
  await page.getByAltText('生成 1').waitFor({ timeout: 12_000 });
  if (api.submitCount !== 1) throw new Error(`刷新后重复提交 Fal：${api.submitCount}`);

  log('derive-and-submit-second-job');
  const firstResult = page.getByAltText('生成 1').locator('xpath=..');
  await firstResult.getByRole('button', { name: '继续创作' }).click();
  await page.getByRole('button', { name: '超分' }).click();
  await page.getByRole('dialog', { name: '超分参数' })
    .getByRole('button', { name: '开始超分' }).click();
  await page.getByAltText('超分 1').waitFor({ timeout: 12_000 });

  log('lineage-adoption-review');
  const finalResult = page.getByAltText('超分 1').locator('xpath=..');
  await finalResult.getByRole('button', { name: '采用结果' }).click();
  await finalResult.getByRole('button', { name: '查看结果详情' }).click();
  const inspector = page.getByRole('complementary', { name: '结果详情' });
  await inspector.getByText('E2E 商品图 / v1').waitFor();
  await inspector.getByText('生成 1').waitFor();
  await page.waitForFunction(() => {
    const element = globalThis.document.querySelector('[aria-label="结果详情"]');
    if (!element) return false;
    const styles = globalThis.getComputedStyle(element);
    return styles.opacity === '1' && styles.backgroundColor.includes('0.97');
  });
  const inspectorOwnsTopLayer = await inspector.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const topElement = globalThis.document.elementFromPoint(
      bounds.left + bounds.width / 2,
      bounds.top + bounds.height / 2,
    );
    return Boolean(topElement && element.contains(topElement));
  });
  if (!inspectorOwnsTopLayer) throw new Error('结果详情被画布节点遮挡');
  if (captureEvidence) {
    await page.screenshot({
      path: join(evidenceDirectory, 'image-mvp-result-lineage-2026-07-23.png'),
      fullPage: true,
    });
  }
  await inspector.getByRole('button', { name: '关闭结果详情' }).click();
  await finalResult.getByRole('button', { name: '提交审核' }).click();

  log('approve-and-export');
  await page.getByRole('button', { name: '审核', exact: true }).click();
  await page.getByRole('button', { name: '通过审核' }).click();
  await page.getByRole('button', { name: '生成生产导出' }).click();
  await page.getByRole('status').filter({ hasText: '已生成 3 个交付文件' }).waitFor({ timeout: 12_000 });

  log('usage-ledger');
  await page.getByRole('button', { name: '用量', exact: true }).click();
  await page.getByText('任务 01 · 生成').waitFor();
  await page.getByText('任务 02 · 超分').waitFor();
  if (api.submitCount !== 2) throw new Error(`任务提交数量异常：${api.submitCount}`);

  await page.waitForLoadState('networkidle');
  await page.evaluate(() => new Promise((resolve) => {
    globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve));
  }));
  await browser.close();
  browser = undefined;

  assertExpectedHttpFailures(httpFailures);
  assertResourceConsoleFailuresAreAccountedFor(resourceConsoleFailures, httpFailures);
  if (requestFailures.length > 0) {
    throw new Error(`浏览器请求失败：${requestFailures.join(' | ')}`);
  }
  if (browserErrors.length > 0) {
    throw new Error(`浏览器错误未清零：${browserErrors.join(' | ')}`);
  }

  process.stdout.write(JSON.stringify({
    status: 'pass',
    project: '图片 MVP E2E',
    falSubmissions: api.submitCount,
    refreshRecovered: true,
    generatedResults: 2,
  }) + '\n');
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}

function safePathname(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}

function assertExpectedHttpFailures(failures) {
  const expected = new Map([
    ['login GET /api/auth/session 401', 1],
    ['login GET /api/studio/state 404', 1],
    ['create-project GET /api/studio/state 404', 1],
  ]);
  const actual = new Map();
  for (const failure of failures) {
    const key = `${failure.step} ${failure.method} ${failure.pathname} ${failure.status}`;
    actual.set(key, (actual.get(key) ?? 0) + 1);
  }
  const unexpected = Array.from(actual.entries())
    .filter(([key, count]) => !expected.has(key) || expected.get(key) !== count)
    .map(([key, count]) => `${key} x${count}`);
  const missing = Array.from(expected.entries())
    .filter(([key, count]) => actual.get(key) !== count)
    .map(([key, count]) => `${key} expected x${count}, actual x${actual.get(key) ?? 0}`);
  if (unexpected.length > 0 || missing.length > 0) {
    throw new Error(`HTTP 失败响应不符合预期：${[...unexpected, ...missing].join(' | ')}`);
  }
}

function assertResourceConsoleFailuresAreAccountedFor(consoleFailures, responseFailures) {
  const remainingResponses = new Map();
  for (const failure of responseFailures) {
    const key = `${failure.pathname} ${failure.status}`;
    remainingResponses.set(key, (remainingResponses.get(key) ?? 0) + 1);
  }
  const unexplained = [];
  for (const failure of consoleFailures) {
    const key = `${failure.pathname} ${failure.status}`;
    const remaining = remainingResponses.get(key) ?? 0;
    if (remaining === 0) {
      unexplained.push(key);
      continue;
    }
    remainingResponses.set(key, remaining - 1);
  }
  if (unexplained.length > 0) {
    throw new Error(
      `存在无对应 HTTP 响应的资源错误：${unexplained.join(' | ')}`,
    );
  }
}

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
    if (label === '图片工作台' && !mobile) {
      await assertSelectedCanvasInteractionBounds(page, mode);
    }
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
      if (Math.abs(metrics.nav.top) > 1 || Math.abs(metrics.nav.right - viewport.width) > 1) {
        throw new Error(`${mode}/${label}: 桌面导航未固定在右上角`);
      }
      if (Math.abs(metrics.nav.width - 68) > 1 || Math.abs(metrics.nav.height - viewport.height) > 1) {
        throw new Error(`${mode}/${label}: 桌面导航尺寸不是 68x${viewport.height}`);
      }
      if (Math.abs(metrics.workspace.left) > 1 || metrics.workspace.right > metrics.nav.left + 1) {
        throw new Error(`${mode}/${label}: 桌面工作区终点或导航边界错误`);
      }
      if (Math.abs(metrics.indicator.width - 2) > 1 || metrics.indicator.height < 20) {
        throw new Error(`${mode}/${label}: 桌面激活指示器未保持纵向`);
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

async function assertSelectedCanvasInteractionBounds(page, mode) {
  const margin = 16;
  await page.waitForFunction((safeMargin) => {
    const flow = globalThis.document.querySelector('.canvas-stage > .react-flow');
    const card = globalThis.document.querySelector('.canvas-node.is-selected');
    const node = card?.closest('.react-flow__node');
    const handle = card?.querySelector('[aria-label="拖拽新增节点"]');
    if (!flow || !node || !handle) return false;
    const flowRect = flow.getBoundingClientRect();
    return [node, handle].every((element) => {
      const rect = element.getBoundingClientRect();
      return rect.left >= flowRect.left + safeMargin
        && rect.right <= flowRect.right - safeMargin
        && rect.top >= flowRect.top + safeMargin
        && rect.bottom <= flowRect.bottom - safeMargin;
    });
  }, margin, { timeout: 2_000 }).catch(() => undefined);
  const metrics = await page.evaluate(() => {
    const flow = globalThis.document.querySelector('.canvas-stage > .react-flow');
    const card = globalThis.document.querySelector('.canvas-node.is-selected');
    const node = card?.closest('.react-flow__node');
    const handle = card?.querySelector('[aria-label="拖拽新增节点"]');
    if (!flow || !node || !handle) return null;
    const toRect = (element) => {
      const rect = element.getBoundingClientRect();
      return { top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left };
    };
    return {
      flow: toRect(flow),
      node: toRect(node),
      handle: toRect(handle),
    };
  });
  if (!metrics) throw new Error(`${mode}/图片工作台: 缺少选中节点或新增节点操作柄`);
  for (const [name, rect] of [['选中节点', metrics.node], ['新增节点操作柄', metrics.handle]]) {
    if (
      rect.left < metrics.flow.left + margin
      || rect.right > metrics.flow.right - margin
      || rect.top < metrics.flow.top + margin
      || rect.bottom > metrics.flow.bottom - margin
    ) {
      throw new Error(
        `${mode}/图片工作台: ${name}超出画布安全区 ${JSON.stringify(metrics)}`,
      );
    }
  }
}

async function exerciseToolPanelMatrix(page) {
  const cases = [
    { tool: '生成', dialog: '生成参数' },
    { tool: '融图', dialog: '融图参数' },
    { tool: '多角度', dialog: '多角度参数', expectScroll: true, screenshot: 'image-mvp-panel-angle-desktop-2026-07-23.png' },
    { tool: '修改光影', dialog: '修改光影参数', expectScroll: true },
    { tool: '去除', dialog: '去除参数' },
    { tool: '抠图', dialog: '抠图参数', screenshot: 'image-mvp-panel-extract-desktop-2026-07-23.png' },
    { tool: '扩图', dialog: '扩图参数' },
    { tool: '超分', dialog: '超分参数' },
  ];

  for (const item of cases) {
    await page.getByRole('button', { name: item.tool, exact: true }).click();
    const panel = page.getByRole('dialog', { name: item.dialog });
    await panel.waitFor();
    await waitForPanelMotion(panel);
    await assertToolPanelGeometry(panel, item.dialog, { expectScroll: item.expectScroll });
    if (captureEvidence && item.screenshot) {
      await page.screenshot({ path: join(evidenceDirectory, item.screenshot), fullPage: true });
    }
    await panel.getByRole('button', { name: '关闭参数面板' }).click();
  }

  await page.setViewportSize({ width: 1024, height: 768 });
  await page.getByRole('button', { name: '修改光影', exact: true }).click();
  const scrollPanel = page.getByRole('dialog', { name: '修改光影参数' });
  await waitForPanelMotion(scrollPanel);
  await assertToolPanelGeometry(scrollPanel, '修改光影参数', { expectScroll: true });
  if (captureEvidence) {
    await page.screenshot({
      path: join(evidenceDirectory, 'image-mvp-panel-scroll-1024-2026-07-23.png'),
      fullPage: true,
    });
  }
  await scrollPanel.getByRole('button', { name: '关闭参数面板' }).click();

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: '生成', exact: true }).click();
  const mobilePanel = page.getByRole('dialog', { name: '生成参数' });
  await page.setViewportSize({ width: 390, height: 844 });
  await waitForPanelMotion(mobilePanel);
  await assertToolPanelGeometry(mobilePanel, '生成参数');
  const mobileBounds = await mobilePanel.boundingBox();
  if (!mobileBounds || Math.abs(mobileBounds.width - 390) > 1 || Math.abs(mobileBounds.height - 844) > 1) {
    throw new Error('生成参数: 移动端面板未占满视口');
  }
  if (captureEvidence) {
    await page.screenshot({
      path: join(evidenceDirectory, 'image-mvp-panel-mobile-sheet-2026-07-23.png'),
      fullPage: true,
    });
  }
  await mobilePanel.getByRole('button', { name: '关闭参数面板' }).click();
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function assertSelectedNodeMediaGeometry(page, imageName) {
  const node = page.locator('.canvas-node.is-selected', {
    has: page.getByAltText(imageName),
  });
  const metrics = await node.evaluate((element) => {
    const header = element.querySelector(':scope > .canvas-node__header');
    const image = element.querySelector(':scope > img');
    const footer = element.querySelector(':scope > .canvas-node__metadata');
    if (!header || !image || !footer) return null;
    const nodeRect = element.getBoundingClientRect();
    const headerRect = header.getBoundingClientRect();
    const imageRect = image.getBoundingClientRect();
    const footerRect = footer.getBoundingClientRect();
    const nodeStyle = globalThis.getComputedStyle(element);
    const headerStyle = globalThis.getComputedStyle(header);
    const footerStyle = globalThis.getComputedStyle(footer);
    return {
      node: {
        top: nodeRect.top,
        right: nodeRect.right,
        bottom: nodeRect.bottom,
        left: nodeRect.left,
        radius: Number.parseFloat(nodeStyle.borderTopLeftRadius),
      },
      header: {
        top: headerRect.top,
        right: headerRect.right,
        bottom: headerRect.bottom,
        left: headerRect.left,
        radiusLeft: Number.parseFloat(headerStyle.borderTopLeftRadius),
        radiusRight: Number.parseFloat(headerStyle.borderTopRightRadius),
      },
      image: {
        top: imageRect.top,
        right: imageRect.right,
        bottom: imageRect.bottom,
        left: imageRect.left,
      },
      footer: {
        top: footerRect.top,
        right: footerRect.right,
        bottom: footerRect.bottom,
        left: footerRect.left,
        radiusLeft: Number.parseFloat(footerStyle.borderBottomLeftRadius),
        radiusRight: Number.parseFloat(footerStyle.borderBottomRightRadius),
      },
      border: {
        top: Number.parseFloat(nodeStyle.borderTopWidth),
        right: Number.parseFloat(nodeStyle.borderRightWidth),
        bottom: Number.parseFloat(nodeStyle.borderBottomWidth),
        left: Number.parseFloat(nodeStyle.borderLeftWidth),
      },
      overflow: nodeStyle.overflow,
    };
  });

  if (!metrics) throw new Error('选中图片节点缺少标题、图片或操作区视觉层');
  if (metrics.overflow !== 'visible') throw new Error('选中节点的外置操作控件会被裁切');
  const tolerance = 0.5;
  if (
    metrics.header.top < metrics.node.top + metrics.border.top - tolerance
    || metrics.header.left < metrics.node.left + metrics.border.left - tolerance
    || metrics.header.right > metrics.node.right - metrics.border.right + tolerance
  ) {
    throw new Error('选中节点标题越过节点内容边界');
  }
  if (
    metrics.image.left < metrics.node.left + metrics.border.left - tolerance
    || metrics.image.right > metrics.node.right - metrics.border.right + tolerance
    || metrics.header.bottom > metrics.image.top + tolerance
    || metrics.image.bottom > metrics.footer.top + tolerance
    || metrics.footer.left < metrics.node.left + metrics.border.left - tolerance
    || metrics.footer.right > metrics.node.right - metrics.border.right + tolerance
    || metrics.footer.bottom > metrics.node.bottom - metrics.border.bottom + tolerance
  ) {
    throw new Error(`选中节点图片或操作区越过稳定内容边界: ${JSON.stringify(metrics)}`);
  }
  const minimumInnerRadius = Math.max(0, metrics.node.radius - 1.5);
  if (metrics.header.radiusLeft < minimumInnerRadius || metrics.header.radiusRight < minimumInnerRadius) {
    throw new Error('选中节点标题未遵循顶部圆角安全区');
  }
  if (metrics.footer.radiusLeft < minimumInnerRadius || metrics.footer.radiusRight < minimumInnerRadius) {
    throw new Error('选中节点操作区未遵循底部圆角安全区');
  }
}

async function assertToolPanelGeometry(panel, dialogName, options = {}) {
  const metrics = await panel.evaluate((element) => {
    const header = element.querySelector('[data-panel-region="header"]');
    const body = element.querySelector('[data-panel-region="body"]');
    const footer = element.querySelector('[data-panel-region="footer"]');
    const action = footer?.querySelector('.generation-footer__run');
    if (!header || !body || !footer || !action) return null;
    const panelRect = element.getBoundingClientRect();
    const headerRect = header.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    const footerRect = footer.getBoundingClientRect();
    const actionRect = action.getBoundingClientRect();
    return {
      panel: { top: panelRect.top, right: panelRect.right, bottom: panelRect.bottom, left: panelRect.left },
      header: { top: headerRect.top, bottom: headerRect.bottom },
      body: {
        top: bodyRect.top,
        bottom: bodyRect.bottom,
        clientHeight: body.clientHeight,
        scrollHeight: body.scrollHeight,
        overflowY: globalThis.getComputedStyle(body).overflowY,
      },
      footer: { top: footerRect.top, bottom: footerRect.bottom },
      actionHeight: actionRect.height,
      viewportWidth: globalThis.innerWidth,
      documentWidth: globalThis.document.documentElement.scrollWidth,
    };
  });

  if (!metrics) throw new Error(`${dialogName}: 缺少三段式面板区域`);
  if (metrics.header.bottom > metrics.body.top + 1 || metrics.body.bottom > metrics.footer.top + 1) {
    throw new Error(`${dialogName}: Header、Body、Footer 发生重叠`);
  }
  if (Math.abs(metrics.actionHeight - 48) > 1) {
    throw new Error(`${dialogName}: 主按钮高度不是 48px，实际 ${metrics.actionHeight}px`);
  }
  if (metrics.body.overflowY !== 'auto') throw new Error(`${dialogName}: Body 不是唯一滚动容器`);
  if (!options.expectScroll && metrics.body.scrollHeight > metrics.body.clientHeight + 1) {
    throw new Error(`${dialogName}: 少内容面板过早滚动`);
  }
  if (metrics.documentWidth > metrics.viewportWidth) throw new Error(`${dialogName}: 页面横向溢出`);
}

async function assertOrdinaryDialogGeometry(dialog, dialogName) {
  const metrics = await dialog.evaluate((element) => {
    const header = element.querySelector('header');
    const body = element.querySelector('[class$="__body"]');
    const footer = element.querySelector('footer');
    if (!header || !body || !footer) return null;
    const dialogRect = element.getBoundingClientRect();
    const headerRect = header.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    const footerRect = footer.getBoundingClientRect();
    const bodyStyle = globalThis.getComputedStyle(body);
    return {
      dialogHeight: dialogRect.height,
      viewportHeight: globalThis.innerHeight,
      headerBottom: headerRect.bottom,
      bodyTop: bodyRect.top,
      bodyBottom: bodyRect.bottom,
      footerTop: footerRect.top,
      paddingLeft: bodyStyle.paddingLeft,
      paddingRight: bodyStyle.paddingRight,
      overflowY: bodyStyle.overflowY,
    };
  });

  if (!metrics) throw new Error(`${dialogName}: 缺少 Header、Body 或 Footer`);
  if (metrics.headerBottom > metrics.bodyTop + 1 || metrics.bodyBottom > metrics.footerTop + 1) {
    throw new Error(`${dialogName}: Dialog 区域发生重叠`);
  }
  if (metrics.dialogHeight > metrics.viewportHeight - 47) throw new Error(`${dialogName}: Dialog 高度超出安全区域`);
  if (metrics.paddingLeft !== '24px' || metrics.paddingRight !== '24px') {
    throw new Error(`${dialogName}: Body 左右安全边距不是 24px`);
  }
  if (metrics.overflowY !== 'auto') throw new Error(`${dialogName}: Body 不是滚动边界`);
}

async function waitForPanelMotion(panel) {
  await panel.evaluate(() => new Promise((resolve) => {
    globalThis.setTimeout(resolve, 320);
  }));
}

function createStatefulApi() {
  let loggedIn = false;
  let revision = 0;
  let statusCalls = 0;
  const snapshots = new Map();
  const projects = [project('project-seed', '默认图片项目')];
  const api = {
    allowCompletion: false,
    submitCount: 0,
    hasRecoverableJob() {
      return Array.from(snapshots.values()).some((snapshot) => (
        snapshot.state.jobs.some((job) => Boolean(job.externalExecution))
      ));
    },
    async handle(route, pathname) {
      const request = route.request();
      const method = request.method();
      const activeProjectId = request.headers()['x-content-studio-project-id'] ?? 'project-seed';

      if (pathname === '/api/auth/session' && method === 'GET') {
        if (!loggedIn) return route.fulfill({ status: 401, json: { error: { code: 'AUTH_REQUIRED', message: '请登录' } } });
        return route.fulfill({ status: 200, json: authPayload(projects.map((item) => item.id)) });
      }
      if (pathname === '/api/auth/login' && method === 'POST') {
        loggedIn = true;
        return route.fulfill({ status: 200, json: {
          status: 'authenticated', expiresAt: '2099-01-01T00:00:00.000Z',
          ...authPayload(projects.map((item) => item.id)),
        } });
      }
      if (pathname === '/api/organization/projects' && method === 'GET') {
        return route.fulfill({ status: 200, json: { projects } });
      }
      if (pathname === '/api/organization/projects' && method === 'POST') {
        const input = request.postDataJSON();
        const created = project('project-image-e2e', input.name, input);
        projects.unshift(created);
        return route.fulfill({ status: 201, json: { project: created } });
      }
      if (pathname === '/api/organization/invitations' && method === 'GET') {
        return route.fulfill({ status: 200, json: { invitations: [] } });
      }
      if (pathname === '/api/organization/members' && method === 'GET') {
        return route.fulfill({ status: 200, json: { members: [] } });
      }
      if (pathname === '/api/studio/state' && method === 'GET') {
        const snapshot = snapshots.get(activeProjectId);
        return snapshot
          ? route.fulfill({ status: 200, json: snapshot })
          : route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: '暂无状态' } } });
      }
      if (pathname === '/api/studio/state' && method === 'PUT') {
        const input = request.postDataJSON();
        revision += 1;
        const snapshot = {
          schemaVersion: 1,
          revision,
          updatedAt: new Date().toISOString(),
          state: input.state,
        };
        snapshots.set(activeProjectId, snapshot);
        return route.fulfill({ status: 200, json: snapshot });
      }
      if (pathname === '/api/assets/images' && method === 'POST') {
        return route.fulfill({ status: 201, json: {
          imageUrl: '/e2e-source.png', contentType: 'image/png', byteLength: sourceImage.byteLength,
        } });
      }
      if (pathname === '/api/fal/jobs' && method === 'POST') {
        api.submitCount += 1;
        return route.fulfill({ status: 202, json: {
          requestId: `fal-e2e-${api.submitCount}`, modelId: 'provider-test-double',
        } });
      }
      if (/^\/api\/fal\/jobs\/[^/]+\/status$/.test(pathname) && method === 'GET') {
        statusCalls += 1;
        const completed = api.allowCompletion;
        return route.fulfill({ status: 200, json: {
          status: completed ? 'completed' : 'running',
          logs: [],
          progress: completed ? 94 : Math.min(88, 30 + statusCalls * 8),
        } });
      }
      if (/^\/api\/fal\/jobs\/[^/]+\/result$/.test(pathname) && method === 'GET') {
        return route.fulfill({ status: 200, json: {
          images: [{ url: '/e2e-result.png', width: 1024, height: 1024 }],
          seed: 42,
          modelId: 'provider-test-double',
          childRequestIds: [`child-${api.submitCount}`],
        } });
      }
      if (/^\/api\/fal\/jobs\/[^/]+$/.test(pathname) && method === 'DELETE') {
        return route.fulfill({ status: 200, json: { canceled: true } });
      }
      return route.fulfill({ status: 404, json: { error: { code: 'E2E_ROUTE_MISSING', message: pathname } } });
    },
  };
  return api;
}

function authPayload(projectIds) {
  return {
    user: {
      id: 'user-e2e-owner', tenantId: 'tenant-e2e', email: 'creator@e2e.test',
      displayName: 'E2E Owner', role: 'owner', projectIds, mfaEnabled: true,
    },
  };
}

function project(id, name, input = {}) {
  return {
    id, tenantId: 'tenant-e2e', name,
    defaultBrand: input.defaultBrand ?? '', defaultSku: input.defaultSku ?? '',
    ownerUserId: 'user-e2e-owner', reviewRequired: input.reviewRequired ?? true,
    status: 'active', createdAt: '2026-07-23T00:00:00.000Z', updatedAt: '2026-07-23T00:00:00.000Z',
  };
}

async function waitFor(check, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('E2E_WAIT_TIMEOUT');
}

function mimeType(pathname) {
  return ({
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
    '.json': 'application/json; charset=utf-8',
  })[extname(pathname)] ?? 'application/octet-stream';
}

function log(step) {
  activeStep = step;
  process.stdout.write(`[image-mvp-e2e] ${step}\n`);
}
