import { test, expect } from '@playwright/test';

test('[ST-07] 편집, GUI 색상, Undo, 공식 SVG 미리보기', {
  tag: ['@SPEC-1.1', '@SPEC-1.3', '@SPEC-4.1', '@SPEC-5.3'],
}, async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '클래스 예제' }).click();
  const source = page.getByRole('textbox', { name: 'Mermaid 코드' });
  await expect(source).toHaveCSS('resize', 'vertical');
  await expect(source).toHaveCSS('padding-top', '15px');
  await source.fill('classDiagram\n  class Invoice');
  const node = page.locator('g.canvas-node').filter({ hasText: 'Invoice' });
  await expect(node).toHaveCount(1);
  await node.click();
  const swatch = page.getByTitle('#e8eefb');
  const canvasSvg = page.locator('svg[aria-label="다이어그램 편집 캔버스"]');
  const palette = page.locator('.selection-bar');
  const canvasBounds = await canvasSvg.boundingBox();
  const paletteBounds = await palette.boundingBox();
  expect(canvasBounds).not.toBeNull();
  expect(paletteBounds).not.toBeNull();
  expect(paletteBounds?.y).toBeGreaterThanOrEqual((canvasBounds?.y ?? 0) + (canvasBounds?.height ?? 0));
  await swatch.click();
  await expect(source).toHaveValue(/@se-uml-layout/);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(source).toHaveValue('classDiagram\n  class Invoice');
  await page.getByRole('button', { name: 'Mermaid 미리보기' }).click();
  await expect(page.getByRole('img', { name: 'Mermaid 자동 배치 결과' })).toBeVisible();
  await expect(palette).toHaveCount(0);
  page.once('dialog', dialog => void dialog.accept());
  await page.getByRole('button', { name: '시퀀스 예제' }).click();
  await expect(page.getByRole('img', { name: 'Mermaid 자동 배치 결과' })).toBeVisible();
});

test('[ST-09] Mermaid adapter updates the team canvas and reports unsupported syntax with its source line', {
  tag: ['@SPEC-1.3', '@SPEC-1.2'],
}, async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Mermaid 코드' });
  await editor.fill('classDiagram\nclass Order\nOrder : +total()\nOrder --> Customer : places');
  await expect(page.locator('.canvas-node').filter({ hasText: 'Order' })).toContainText('+total()');
  await expect(page.locator('.canvas-node').filter({ hasText: 'Customer' })).toHaveCount(1);

  await editor.fill('sequenceDiagram\nparticipant A as 고객\nparticipant B\nalt 승인\nloop 재시도\nA->>B: 요청\nend\nelse 거절\nB-->>A: 응답\nend');
  await expect(page.locator('.canvas-node').filter({ hasText: '고객' })).toHaveCount(1);
  await expect(page.getByText('loop: 재시도')).toBeVisible();
  await expect(page.getByText('응답', { exact: true })).toBeVisible();

  await editor.fill('sequenceDiagram\n%% 사용자 주석\nbreak 중단\nA->>B: 요청\nend');
  await expect(page.locator('.feedback.error')).toContainText('3행');
  await expect(page.locator('.line-numbers .error-line')).toHaveText('3');
  await expect(page.getByText('응답', { exact: true })).toBeVisible();
});

test('[ST-10] shows critical options in the team canvas and retains their syntax in the official preview', {
  tag: ['@SPEC-1.3'],
}, async ({ page }) => {
  await page.goto('/');
  const code = 'sequenceDiagram\ncritical 결제 승인\ncritical 재고 확인\nA->>B: 요청\nend\noption 시간 초과\nB-->>A: 대기\noption 권한 거부\nB-->>A: 실패\nend';
  const editor = page.getByRole('textbox', { name: 'Mermaid 코드' });
  await editor.fill(code);
  await expect(page.locator('.sequence-frame rect')).toHaveCount(2);
  await expect(page.locator('.sequence-frame line')).toHaveCount(2);
  await expect(page.getByText('critical: 결제 승인')).toBeVisible();
  await expect(page.getByText('critical: 재고 확인')).toBeVisible();
  await expect(page.getByText('option: 시간 초과')).toBeVisible();
  await expect(page.getByText('option: 권한 거부')).toBeVisible();
  await page.getByRole('button', { name: 'Mermaid 미리보기' }).click();
  const preview = page.getByRole('img', { name: 'Mermaid 자동 배치 결과' });
  await expect(preview).toBeVisible();
  const svgSource = () => preview.evaluate((image: HTMLImageElement) =>
    fetch(image.src).then(response => response.text()).catch(() => ''));
  await expect.poll(svgSource).toContain('권한 거부');
  await editor.fill(code.replace('권한 거부', '취소'));
  await expect.poll(svgSource).toContain('취소');
});

test('[ST-08] reports an inactive participant at its original line and keeps the previous canvas', {
  tag: ['@SPEC-1.2'],
}, async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Mermaid 코드' });
  const normal = 'sequenceDiagram\nparticipant A\nparticipant B\nA->>B: keep';
  await editor.fill(normal);
  await expect(page.getByText('keep', { exact: true })).toBeVisible();
  await editor.fill(normal + '\n%% comment\n\ndeactivate B');
  await expect(page.locator('.feedback.error')).toContainText('7행: 활성화되지 않은 참여자: B');
  await expect(page.locator('.line-numbers .error-line')).toHaveText('7');
  await expect(page.getByText('keep', { exact: true })).toBeVisible();
  await editor.fill(normal.replace('keep', 'fixed'));
  await expect(page.locator('.line-numbers .error-line')).toHaveCount(0);
  await expect(page.getByText('fixed', { exact: true })).toBeVisible();
});

test('[ST-31] 중간에 입력한 참여자 이름과 기존 배치 주석을 보존한다', {
  tag: ['@SPEC-1.1', '@SPEC-3.1', '@SPEC-3.2'],
}, async ({ page }) => {
  await page.goto('/');
  const code = page.getByRole('textbox', { name: 'Mermaid 코드' });
  const meta = { version: 1, nodes: {
    'participant:A': { x: 60, y: 70, width: 190, height: 70, color: '#ffffff', placement: 'manual' },
  } };
  const prefix = 'sequenceDiagram\nparticipant A\nparticipant ';
  await code.fill(prefix + '\nA->>A: keep\n%% @se-uml-layout ' + JSON.stringify(meta));
  await code.evaluate((el: HTMLTextAreaElement, index) => el.setSelectionRange(index, index), prefix.length);
  await code.pressSequentially('F');
  await expect(page.locator('[data-node-id="participant:F"]')).toBeVisible();
  await code.pressSequentially('ed');
  await expect(page.locator('[data-node-id="participant:Fed"]')).toBeVisible();
  const value = await code.inputValue();
  expect(value).toContain(prefix + 'Fed\nA->>A: keep');
  const metadata = value.split('%% @se-uml-layout ')[1];
  expect(JSON.parse(metadata).nodes['participant:A']).toEqual(meta.nodes['participant:A']);
  await expect(page.locator('.feedback.error')).toHaveCount(0);
});

test('[ST-33] 클래스 멤버 구획과 관계선의 선종·마커를 구분한다', {
  tag: ['@SPEC-1.3'],
}, async ({ page }) => {
  await page.goto('/');
  const code = page.getByRole('textbox', { name: 'Mermaid 코드' });
  const relations = [
    ['--', null, null, false], ['-->', 'end', 'arrow', false],
    ['<|--', 'start', 'triangle-empty', false], ['--|>', 'end', 'triangle-empty', false],
    ['..|>', 'end', 'triangle-empty', true], ['..>', 'end', 'arrow', true],
    ['o--', 'start', 'diamond-empty', false], ['*--', 'start', 'diamond-filled', false],
  ] as const;
  await code.fill(['classDiagram', 'A : +int id', 'A : +run()', ...relations.map(([op], i) => `A ${op} B${i}`)].join('\n'));
  await expect(page.locator('[data-node-id="class:A"] .member-divider')).toHaveCount(1);
  await expect(page.locator('[data-node-id="class:B0"] .member-divider')).toHaveCount(0);
  for (const [i, [, side, marker, dashed]] of relations.entries()) {
    const line = page.locator('.edge-line').nth(i);
    expect(await line.getAttribute('stroke-dasharray')).toBe(dashed ? '6 5' : null);
    for (const end of ['start', 'end']) {
      const attr = await line.getAttribute('marker-' + end);
      if (end === side) expect(attr).toMatch(new RegExp(marker + '\\)$'));
      else expect(attr).toBeNull();
    }
  }
});

test('[ST-32] 클래스 중간 삽입과 한글 조합 후에도 원문과 선택 위치를 보존한다', {
  tag: ['@SPEC-1.1', '@SPEC-3.1'],
}, async ({ page, context }) => {
  await page.goto('/');
  const code = page.getByRole('textbox', { name: 'Mermaid 코드' });
  const original = 'classDiagram\nclass AC\n%% 설명\nclass Last';
  await code.fill(original);
  const insert = original.indexOf('AC') + 1;
  await code.evaluate((el: HTMLTextAreaElement, at) => el.setSelectionRange(at, at), insert);
  await code.pressSequentially('BC');
  await expect(page.locator('[data-node-id="class:ABCC"]')).toBeVisible();
  const at = (await code.inputValue()).indexOf('설명');
  await code.evaluate((el: HTMLTextAreaElement, at) => el.setSelectionRange(at, at + 2), at);
  const cdp = await context.newCDPSession(page);
  for (const text of ['ㅎ', '하', '한']) {
    await cdp.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 });
  }
  await cdp.send('Input.insertText', { text: '한글' });
  await expect(code).toHaveValue('classDiagram\nclass ABCC\n%% 한글\nclass Last');
  expect(await code.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(at + 2);
  await expect(page.locator('.feedback.error')).toHaveCount(0);
});

test('[ST-38] Enter가 들여쓰기를 이어 쓰고 입력·Undo·Redo와 한글 조합을 보존한다', {
  tag: ['@SPEC-1.1', '@SPEC-5.3'],
}, async ({ page, context }) => {
  await page.goto('/');
  const code = page.getByRole('textbox', { name: 'Mermaid 코드' });
  const source = 'classDiagram\n  class A';
  await code.fill(source);
  await code.press('End');
  await code.press('Enter');
  await expect(code).toHaveValue(source + '\n  ');
  expect(await code.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(source.length + 3);
  await code.press('Control+z');
  await expect(code).toHaveValue(source);
  await code.press('Control+Shift+z');
  await expect(code).toHaveValue(source + '\n  ');
  await code.press('Control+End');
  await code.pressSequentially('%% ');
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: '한', selectionStart: 1, selectionEnd: 1 });
  await cdp.send('Input.insertText', { text: '한글' });
  await expect(code).toHaveValue(source + '\n  %% 한글');
  await code.press('Enter');
  await expect(code).toHaveValue(source + '\n  %% 한글\n  ');
  await expect(page.locator('.feedback.error')).toHaveCount(0);
});

test('[ST-35] 클래스와 시퀀스 캔버스의 글꼴과 크기가 일치한다', {
  tag: ['@SPEC-4.2'],
}, async ({ page }) => {
  await page.goto('/');
  for (const example of ['클래스 예제', '시퀀스 예제']) {
    await page.getByRole('button', { name: example }).click();
    const fonts = await page.locator('.canvas-world text').evaluateAll(texts =>
      [...new Set(texts.map(text => {
        const style = getComputedStyle(text);
        return style.fontSize + ' ' + style.fontFamily;
      }))]);
    expect(fonts).toEqual(['32px Arial, sans-serif']);
  }
});
