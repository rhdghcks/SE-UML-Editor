import { expect, test } from '@playwright/test';

test('[TC-SYNC-3.1-03] class layout displays saved bends and keeps the routed edge after code edits', {
  tag: ['@SPEC-3.1', '@SPEC-2.3'],
}, async ({ page }) => {
  await page.goto('/');
  const code = page.getByRole('textbox', { name: 'Mermaid 코드' });
  const route = { key: JSON.stringify(['class:A', '-->', 'class:B', 0]), points: [{ x: 320, y: 350 }] };
  await code.fill('classDiagram\nA --> B\n%% @se-uml-route ' + JSON.stringify(route));
  const edge = page.locator('svg.diagram-svg polyline').first();
  await expect(edge).toHaveAttribute('points', /320,350/);
  await code.fill('classDiagram\nA --> B\nB --> C');
  await expect(edge).toHaveAttribute('points', /320,350/);
  await expect(page.locator('g.canvas-node')).toHaveCount(3);
});

for (const [id, header, keyword] of [['TC-CMN-9.2-01', 'classDiagram', 'class'], ['TC-CMN-9.2-02', 'sequenceDiagram', 'participant']]) {
  test(`[${id}] ${header} renders 30 objects within one second and undoes an invalid draft`, {
    tag: ['@SPEC-9.2', '@SPEC-1.1', '@SPEC-1.2', '@SPEC-5.3'],
  }, async ({ page }) => {
    await page.goto('/');
    const editor = page.getByRole('textbox', { name: 'Mermaid 코드' });
    const source = [header, ...Array.from({ length: 30 }, (_, i) => keyword + ' Node' + i)].join('\n');
    await editor.evaluate(element => {
      element.addEventListener('input', () => performance.mark('source-input'), { once: true, capture: true });
    });
    await editor.fill(source);
    const elapsed = await page.evaluate(async () => {
      const start = performance.getEntriesByName('source-input')[0].startTime;
      do {
        await new Promise(requestAnimationFrame);
        if (document.querySelectorAll('g.canvas-node').length === 30) break;
      } while (performance.now() - start < 1000);
      return performance.now() - start;
    });
    expect(elapsed).toBeLessThan(1000);
    await expect(page.locator('g.canvas-node')).toHaveCount(30);
    await editor.fill(source + '\n' + keyword + ' Overflow');
    await expect(page.locator('.feedback.error')).toContainText('30');
    await expect(page.locator('g.canvas-node')).toHaveCount(30);
    await editor.press('Control+z');
    await expect(editor).toHaveValue(source);
    await expect(page.locator('.feedback.error')).toHaveCount(0);
  });
}

test('[TC-CMN-9.2-03] Class와 Sequence의 1·10·20·30개 입력을 각각 세 번 반영한다', {
  tag: ['@SPEC-9.2', '@SPEC-1.1'],
}, async ({ page }, info) => {
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Mermaid 코드' });
  const samples = [];
  for (const [header, keyword] of [['classDiagram', 'class'], ['sequenceDiagram', 'participant']]) {
    for (const count of [1, 10, 20, 30]) {
      for (let trial = 1; trial <= 3; trial++) {
        const names = Array.from({ length: count }, (_, i) => `N${trial}x${i}`);
        const last = names[count - 1];
        await editor.evaluate(el => el.addEventListener('input', () => performance.mark('trial-input'), { once: true, capture: true }));
        await editor.fill([header, ...names.map(name => keyword + ' ' + name)].join('\n'));
        const elapsed = await page.evaluate(async ({ last, count }) => {
          const start = performance.getEntriesByName('trial-input').at(-1)!.startTime;
          do {
            await new Promise(requestAnimationFrame);
            const nodes = document.querySelectorAll('g.canvas-node');
            if (nodes.length === count && [...nodes].some(n => n.textContent === last)) return performance.now() - start;
          } while (performance.now() - start <= 1000);
          throw new Error('Expected diagram did not appear within one second');
        }, { last, count });
        expect(elapsed).toBeLessThanOrEqual(1000);
        samples.push({ header, count, trial, elapsed });
      }
    }
  }
  await info.attach('render-times.json', { body: JSON.stringify(samples), contentType: 'application/json' });
});
