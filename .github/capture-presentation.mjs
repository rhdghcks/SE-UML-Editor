import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
await mkdir('screenshots', { recursive: true });
const browser = await chromium.launch({headless: true});
try {
  const page = await browser.newPage({viewport:{width:1600,height:900},deviceScaleFactor:2});
  await page.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
  const editor=page.getByRole('textbox',{name:'Mermaid 코드',exact:true});
  await editor.waitFor();
  if (await page.getByText(/개발용 화면|개발용 미리보기|팀 통합용 샘플|최종 UI가 아닙니다/).count()) throw new Error('Development-only copy remains');
  await page.screenshot({path:'screenshots/sequence.png',fullPage:true,animations:'disabled'});
  const code = `classDiagram
    class DiagramDocument {
        +source: string
        +model: DiagramModel
        +layout: LayoutMap
    }
    class ClassDiagram {
        +nodes: ClassNode[]
        +relations: ClassRelation[]
    }
    class SequenceDiagram {
        +participants: Participant[]
        +steps: SequenceStep[]
    }
    class NodeLayout {
        +x: number
        +y: number
        +width: number
        +height: number
    }
    DiagramDocument --> ClassDiagram
    DiagramDocument --> SequenceDiagram
    DiagramDocument --> NodeLayout`;
  await editor.fill(code);
  await page.locator('g.canvas-node').nth(3).waitFor();
  await page.waitForFunction(()=>document.querySelectorAll('g.canvas-node').length===4);
  await page.waitForTimeout(1200);
  const reset = page.getByRole('button',{name:'보기 초기화'});
  if(await reset.count()) await reset.click();
  await page.screenshot({path:'screenshots/class.png',fullPage:true,animations:'disabled'});
  await page.locator('.workspace').screenshot({path:'screenshots/class-workspace.png',animations:'disabled'});
} finally {await browser.close();}
