import { describe, expect, it } from 'vitest';
import { BasicMermaidParser } from '../../../src/adapters/basic-mermaid-parser';
import { GridLayout } from '../../../src/adapters/grid-layout';
import { arrangeClasses } from '../../../src/adapters/elk-layout';
import { DiagramStore } from '../../../src/core/diagram-store';
import { readRoutes, routeKeys } from '../../../src/core/manual-routes';

const parser = new BasicMermaidParser();
const grid = new GridLayout();
describe('M2 layout [SPEC-3.1]', () => {
  it('서로 연결되지 않은 두 계층 묶음을 나란히 배치한다', async () => {
    const model = parser.parse('classDiagram\nA <|-- B\nC <|-- D');
    if (model.kind !== 'class') throw new Error();
    const boxes = grid.layout(model, {});
    const result = await arrangeClasses(model, boxes, Object.keys(boxes));
    expect(result['class:A'].y).toBe(result['class:C'].y);
    expect(result['class:C'].x).toBeGreaterThan(result['class:A'].x + result['class:A'].width);
  });
  it.each(['Parent <|-- Child', 'Child --|> Parent', 'Child ..|> Parent'])('상속·구현의 상위 클래스를 위에 배치한다: %s', async relation => {
    const model = parser.parse('classDiagram\n' + relation);
    if (model.kind !== 'class') throw new Error();
    const boxes = grid.layout(model, {});
    const arranged = await arrangeClasses(model, boxes, Object.keys(boxes));
    expect(arranged['class:Parent'].y + arranged['class:Parent'].height).toBeLessThan(arranged['class:Child'].y);
  });

  it('추가 객체를 멀리 이동한 기존 이웃 가까이 배치하고 기존 위치·크기·색상을 보존한다', async () => {
    const model = parser.parse('classDiagram\nA --> B');
    if (model.kind !== 'class') throw new Error();
    const pinned = { x: 1600, y: 1200, width: 300, height: 160, color: '#ffeeaa', placement: 'manual' as const };
    const boxes = grid.layout(model, { 'class:A': pinned });
    const arranged = await arrangeClasses(model, boxes, ['class:B']);
    expect(arranged['class:A']).toEqual(pinned);
    expect(arranged['class:B'].x).toBeGreaterThan(1900);
    expect(Math.abs(arranged['class:B'].y - 1200)).toBeLessThan(200);
  });
  it('[IT-03] places related classes in layers while keeping existing boxes', async () => {
    const model = parser.parse('classDiagram\nA --> B');
    if (model.kind !== 'class') throw new Error();
    const boxes = grid.layout(model, {});
    const arranged = await arrangeClasses(model, boxes, Object.keys(boxes));
    expect(arranged['class:B'].x).toBeGreaterThan(arranged['class:A'].x);
    const pinned = { ...arranged['class:A'], x: 400, y: 200 };
    const next = await arrangeClasses(model, { ...arranged, 'class:A': pinned }, ['class:B']);
    expect(next['class:A']).toEqual(pinned);
  });

  it('places a new sequence lane after the existing participant', () => {
    const model = parser.parse('sequenceDiagram\nparticipant A\nparticipant B');
    const a = { x: 600, y: 200, width: 170, height: 70, color: '#ffffff' };
    const layout = grid.layout(model, { 'participant:A': a });
    expect(layout['participant:B'].x).toBeGreaterThan(770);
  });

  it('preserves manual bends across unrelated relation insertion and file round-trip [SPEC-2.3][SPEC-5.2]', () => {
    const source = 'classDiagram\nA --> B';
    const model = parser.parse(source);
    if (model.kind !== 'class') throw new Error();
    const key = routeKeys(model.relations)[0];
    const points = [{ x: 123, y: 321 }];
    const store = new DiagramStore(parser, grid, source + '\n%% @se-uml-route ' + JSON.stringify({ key, points }));
    store.updateSource('classDiagram\nX --> Y\nA --> B');
    store.moveNode('class:A', 12, 14);
    store.openSource(store.getPersistedSource());
    expect(readRoutes(store.getSnapshot().source).get(key)).toEqual(points);
  });
});

it('[IT-07] discards a late layout after a manual move without adding an undo step [SPEC-3.1][SPEC-5.3]', async () => {
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const store = new DiagramStore(parser, grid, 'classDiagram\nclass A', undefined,
    async (_model, boxes) => {
      await waiting;
      return { ...boxes, 'class:A': { ...boxes['class:A'], x: 999 } };
    });
  await Promise.resolve();
  store.moveNode('class:A', 123, 80);
  release();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(store.getSnapshot().layout['class:A'].x).toBe(123);
  store.undo();
  expect(store.canUndo()).toBe(false);
});
