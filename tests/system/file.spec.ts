import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test.beforeEach(async ({ page }) => {
  // OS 저장 창은 자동화할 수 없다. 저장 창이 없는 브라우저처럼 만들어 다운로드 경로로 파일을 받는다.
  await page.addInitScript(() => Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }));
  await page.goto('/');
  await page.getByRole('button', { name: '클래스 예제' }).click();
});

test('[ST-12] 코드 영역에서 Ctrl+S로 작업 파일을 저장한다', {
  tag: ['@SPEC-5.1'],
}, async ({ page }) => {
  const source = page.getByRole('textbox', { name: 'Mermaid 코드' });
  await source.fill('classDiagram\n  class Invoice');
  await expect(page.getByText(/저장 안 됨/)).toBeVisible();

  const downloading = page.waitForEvent('download');
  await source.press('ControlOrMeta+s');
  const download = await downloading;

  expect(download.suggestedFilename()).toBe('diagram.mmd');
  const path = await download.path();
  if (!path) throw new Error('다운로드가 완료되지 않았습니다.');
  expect(await readFile(path, 'utf8')).toMatch(/^classDiagram\n {2}class Invoice\n%% @se-uml-layout /);
  await expect(page.getByText(/저장 안 됨/)).toBeHidden();
});

test('[ST-14] 코드 영역의 Ctrl+Z와 Ctrl+Shift+Z는 코드 편집과 GUI 편집을 한 이력으로 되돌린다', {
  tag: ['@SPEC-5.3', '@SPEC-3.2'],
}, async ({ page }) => {
  const source = page.getByRole('textbox', { name: 'Mermaid 코드' });
  await source.fill('classDiagram\n  class Invoice');
  await page.locator('g.canvas-node').filter({ hasText: 'Invoice' }).click();
  await page.getByTitle('#e8eefb').click();
  const colored = await source.inputValue();
  expect(colored).toMatch(/#e8eefb/);

  await source.press('ControlOrMeta+z');
  await expect(source).toHaveValue('classDiagram\n  class Invoice');
  await source.press('ControlOrMeta+z');
  await expect(source).not.toHaveValue(/Invoice/);
  await source.press('ControlOrMeta+Shift+z');
  await source.press('ControlOrMeta+Shift+z');
  await expect(source).toHaveValue(colored);
});

test('[ST-13] 저장하지 않은 변경이 있으면 예제를 열기 전에 확인하고, 취소하면 작업을 유지한다', {
  tag: ['@SPEC-5.2'],
}, async ({ page }) => {
  const source = page.getByRole('textbox', { name: 'Mermaid 코드' });
  await source.fill('classDiagram\n  class Invoice');
  const asked = page.waitForEvent('dialog');
  page.once('dialog', dialog => void dialog.dismiss());

  await page.getByRole('button', { name: '시퀀스 예제' }).click();

  expect((await asked).message()).toContain('저장하지 않은 변경');
  await expect(source).toHaveValue('classDiagram\n  class Invoice');
});

// SVG 좌표를 화면 좌표로 바꿔 드래그한다.
async function toScreen(page: Page, x: number, y: number) {
  return page.locator('svg.diagram-svg').evaluate((svg: SVGSVGElement, point) => {
    const matrix = svg.getScreenCTM();
    if (!matrix) throw new Error('SVG 좌표 변환을 찾을 수 없습니다.');
    const result = new DOMPoint(point.x, point.y).matrixTransform(matrix);
    return { x: result.x, y: result.y };
  }, { x, y });
}
async function dragSvg(page: Page, from: [number, number], to: [number, number]) {
  const a = await toScreen(page, ...from), b = await toScreen(page, ...to);
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 4 }); await page.mouse.up();
}
// 다시 열었을 때 같아야 하는 화면 상태: 노드의 좌표·크기·색상과 간선 경로
async function picture(page: Page) {
  const nodes = await page.locator('g.canvas-node .node-box').evaluateAll(rects => rects.map(rect =>
    ['x', 'y', 'width', 'height', 'fill'].map(name => rect.getAttribute(name)).join(' ')));
  const edges = await page.locator('.edge-line').evaluateAll(lines => lines.map(line => line.getAttribute('points')));
  return { nodes, edges };
}

test('[ST-20] 좌표·크기·색상·꺾임을 편집해 저장한 파일을 다른 문서를 연 뒤 다시 열면 그대로 복원된다', {
  tag: ['@SPEC-5.1', '@SPEC-5.2', '@SPEC-3.2'],
}, async ({ page }) => {
  const source = page.getByRole('textbox', { name: 'Mermaid 코드' });
  const boxes = {
    'class:A': { x: 60, y: 70, width: 190, height: 112, color: '#ffffff', placement: 'auto' },
    'class:B': { x: 350, y: 70, width: 190, height: 112, color: '#ffffff', placement: 'auto' },
  };
  await source.fill('classDiagram\nA --> B\n%% @se-uml-layout ' + JSON.stringify({ version: 1, nodes: boxes }));
  await page.getByRole('checkbox', { name: '노드·간선 스냅' }).uncheck();

  for (const x of [280, 320]) {                                      // 선 더블클릭으로 꺾임점 2개
    const point = await toScreen(page, x, 126);
    await page.mouse.dblclick(point.x, point.y);
  }
  await expect(page.locator('.bend-handle')).toHaveCount(2);
  await dragSvg(page, [300, 126], [300, 206]);                       // 간선 꺾기
  await page.locator('[data-node-id="class:A"] .node-box').click();
  await page.getByTitle('#dff2e5').click();                          // 색상
  await dragSvg(page, [245, 177], [285, 207]);                       // 크기 조절 핸들
  await dragSvg(page, [400, 100], [430, 300]);                       // B 이동
  const edited = await picture(page);
  expect(edited.nodes).toEqual(['60 70 230 142 #dff2e5', '380 270 190 112 #ffffff']);

  const downloading = page.waitForEvent('download');
  await source.press('ControlOrMeta+s');
  const path = await (await downloading).path();
  if (!path) throw new Error('다운로드가 완료되지 않았습니다.');
  await expect(page.getByText(/저장 안 됨/)).toBeHidden();

  await page.getByRole('button', { name: '시퀀스 예제' }).click();
  await expect(source).toHaveValue(/^sequenceDiagram/);
  await page.locator('input[type=file]').setInputFiles(path);

  await expect(source).toHaveValue(/^classDiagram\nA --> B/);
  expect(await picture(page)).toEqual(edited);
  await expect(page.getByText(/저장 안 됨/)).toBeHidden();
});

test('[ST-21] 저장할 때마다 덮어쓰지 않고 diagram.mmd, diagram(1).mmd 순서로 새 파일을 만든다', {
  tag: ['@SPEC-5.1'],
}, async ({ page }) => {
  const source = page.getByRole('textbox', { name: 'Mermaid 코드' });
  const save = async () => {
    const downloading = page.waitForEvent('download');
    await source.press('ControlOrMeta+s');
    const download = await downloading;
    const path = await download.path();
    if (!path) throw new Error('다운로드가 완료되지 않았습니다.');
    return { name: download.suggestedFilename(), text: await readFile(path, 'utf8') };
  };

  await source.fill('classDiagram\n  class Invoice');
  const first = await save();
  await source.fill('classDiagram\n  class Invoice\n  class Order');
  const second = await save();

  expect([first.name, second.name]).toEqual(['diagram.mmd', 'diagram(1).mmd']);
  expect(first.text).toMatch(/^classDiagram\n {2}class Invoice\n%% @se-uml-layout /);
  expect(second.text).toMatch(/^classDiagram\n {2}class Invoice\n {2}class Order\n%% @se-uml-layout /);
});

test('[ST-36] 가져오기 오류와 새 문서 확인 취소는 현재 작업을 보존한다', {
  tag: ['@SPEC-1.4', '@SPEC-1.2', '@SPEC-5.2'],
}, async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Mermaid 코드', exact: true });
  const original = await editor.inputValue();
  await page.getByRole('button', { name: '가져오기', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const draft = dialog.getByRole('textbox');
  await draft.pressSequentially('X');
  await draft.press('Control+z');
  await expect(draft).toHaveValue('');
  await draft.fill('flowchart LR\nA --> B');
  await dialog.getByRole('button', { name: '코드 가져오기' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(page.locator('textarea.code-input-area')).toHaveValue(original);
  await draft.fill('classDiagram\nclass Draft');
  const pending = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: '파일 선택' }).click();
  const chooser = await pending;
  await chooser.setFiles([]);
  await expect(draft).toHaveValue('classDiagram\nclass Draft');
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'invalid.mmd', mimeType: 'text/plain', buffer: Buffer.from('invalid'),
  });
  await expect(dialog.getByRole('alert')).toContainText('열 수 없는 파일');
  await expect(draft).toHaveValue('classDiagram\nclass Draft');
  await draft.fill('classDiagram\nclass Imported');
  await dialog.getByRole('button', { name: '코드 가져오기' }).click();
  await expect(page.locator('[data-node-id="class:Imported"]')).toBeVisible();
  const dirty = 'classDiagram\nclass Keep';
  await editor.fill(dirty);
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: '새로 만들기' }).click();
  await expect(editor).toHaveValue(dirty);
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '새로 만들기' }).click();
  await expect(editor).toHaveValue('sequenceDiagram');
  await expect(page.locator('g.canvas-node')).toHaveCount(0);
  const importButton = page.getByRole('button', { name: '가져오기', exact: true });
  await importButton.click();
  await draft.focus();
  await draft.press('Shift+Tab');
  expect(await page.evaluate(() => document.activeElement?.closest('dialog') !== null
    || document.activeElement === document.body)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await importButton.click();
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'from-file.mmd', mimeType: 'text/plain', buffer: Buffer.from('classDiagram\nclass FromFile'),
  });
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-node-id="class:FromFile"]')).toBeVisible();
});

/** Use world coordinates rather than the root viewBox, including pan and zoom. */
async function worldPoint(page: Page, x: number, y: number) {
  return page.locator('g.canvas-world').evaluate((world: SVGGElement, p) => {
    const matrix = world.getScreenCTM();
    if (!matrix) throw new Error('Missing world transform');
    const result = new DOMPoint(p.x, p.y).matrixTransform(matrix);
    return { x: result.x, y: result.y };
  }, { x, y });
}
async function dragWorld(page: Page, from: [number, number], to: [number, number]) {
  const a = await worldPoint(page, ...from), b = await worldPoint(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
}
const edgeFixture = 'classDiagram\nA --> B : relationship\n%% @se-uml-layout ' + JSON.stringify({
  version: 1, nodes: {
    'class:A': { x: 60, y: 70, width: 190, height: 112, color: '#ffffff', placement: 'manual' },
    'class:B': { x: 350, y: 70, width: 190, height: 112, color: '#ffffff', placement: 'manual' },
  },
});

test('dragging a straight labelled class edge creates only one bend at the grabbed position', { tag: ['@SPEC-2.2', '@SPEC-2.3', '@SPEC-5.3'] }, async ({ page }) => {
  const source = page.getByRole('textbox', { name: 'Mermaid 코드' });
  await source.fill(edgeFixture);
  await expect(page.locator('.edge-line')).toHaveAttribute('points', '250,126 350,126');
  await dragWorld(page, [275, 126], [275, 215]);
  await expect(page.locator('.bend-handle')).toHaveCount(1);
  const line = page.locator('.edge-line');
  const pointAt = async (index: number) => (await line.getAttribute('points'))!.split(' ')[index].split(',').map(Number);
  const firstBend = await pointAt(1);
  expect(Math.abs(firstBend[0] - 275)).toBeLessThan(3);
  expect(Math.abs(firstBend[1] - 215)).toBeLessThan(3);
  await dragWorld(page, [firstBend[0], firstBend[1]], [290, 245]);
  await expect(page.locator('.bend-handle')).toHaveCount(1);
  const secondBend = await pointAt(1);
  expect(Math.abs(secondBend[0] - 290)).toBeLessThan(3);
  expect(Math.abs(secondBend[1] - 245)).toBeLessThan(3);
  const points = await line.getAttribute('points');
  expect(points?.split(' ')).toHaveLength(3);
  await source.press('ControlOrMeta+z');
  expect(await pointAt(1)).toEqual(firstBend);
  await source.press('ControlOrMeta+z');
  await expect(line).toHaveAttribute('points', '250,126 350,126');
});

test('class endpoints can be moved independently and survive save, reload and undo', { tag: ['@SPEC-2.3', '@SPEC-5.2', '@SPEC-5.3'] }, async ({ page }) => {
  const source = page.getByRole('textbox', { name: 'Mermaid 코드' });
  await source.fill(edgeFixture);
  const line = page.locator('.edge-line');
  await expect(line).toHaveAttribute('points', '250,126 350,126');
  const middle = await worldPoint(page, 300, 126);
  await page.mouse.click(middle.x, middle.y);
  await expect(page.locator('.endpoint-handle')).toHaveCount(2);
  await dragWorld(page, [250,126], [155,70]);
  const coordinates = async () => (await line.getAttribute('points'))!.split(' ').map(p => p.split(',').map(Number));
  const first = await coordinates();
  expect(Math.abs(first[0][0] - 155)).toBeLessThan(3);
  expect(first[0][1]).toBe(70);
  expect(first.at(-1)).toEqual([350,126]);
  await dragWorld(page, [350,126], [445,182]);
  const second = await coordinates();
  expect(second[0]).toEqual(first[0]);
  expect(Math.abs(second.at(-1)![0] - 445)).toBeLessThan(3);
  expect(second.at(-1)![1]).toBe(182);
  await expect(page.locator('.bend-handle')).toHaveCount(0);
  await source.press('ControlOrMeta+z');
  expect(await coordinates()).toEqual(first);
  await source.press('ControlOrMeta+Shift+z');
  expect(await coordinates()).toEqual(second);
  const downloading = page.waitForEvent('download');
  await source.press('ControlOrMeta+s');
  const path = await (await downloading).path();
  if (!path) throw new Error('Missing saved file');
  expect(await readFile(path, 'utf8')).toContain('"anchors"');
  await page.getByRole('button', { name: '시퀀스 예제' }).click();
  await page.locator('input[type=file]').setInputFiles(path);
  await expect.poll(coordinates).toEqual(second);
});

test('sequence messages render distinct synchronous, dashed, asynchronous and cross markers', { tag: ['@SPEC-1.3'] }, async ({ page }) => {
  const source = page.getByRole('textbox', { name: 'Mermaid 코드' });
  await source.fill('sequenceDiagram\nparticipant A\nparticipant B\nA->>B: sync\nB-->>A: response\nA-)B: async\nB--)A: async reply\nA-xB: failure\nB--xA: failed reply\nA->B: plain\nB-->A: dashed plain');
  await expect(page.locator('.feedback')).toHaveText('문법 오류 없음');
  const lines = page.locator('.edge-line');
  await expect(lines).toHaveCount(8);
  const styles = await lines.evaluateAll(items => items.map(line => ({
    marker: line.getAttribute('marker-end'), dash: line.getAttribute('stroke-dasharray'),
  })));
  expect(styles[0].marker).toContain('triangle-filled');
  expect(styles[1].dash).toBe('6 5');
  expect(styles[2].marker).toMatch(/-arrow\)$/);
  expect(styles[3].dash).toBe('6 5');
  expect(styles[4].marker).toContain('-cross');
  expect(styles[5].dash).toBe('6 5');
  expect(styles[6].marker).toBeNull();
  expect(styles[7].dash).toBe('6 5');
});
