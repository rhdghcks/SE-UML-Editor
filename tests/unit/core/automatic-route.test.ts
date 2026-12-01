import { describe, expect, it } from 'vitest';
import { automaticRoute, automaticLabelPosition, crossesBox } from '../../../src/core/automatic-route';
import { canvasEdges } from '../../../src/core/diagram-geometry';
import type { DiagramDocument, NodeLayout } from '../../../src/core/types';
import { writeRoute } from '../../../src/core/route-editing';

const box = (x: number, y: number): NodeLayout => ({ x, y, width: 100, height: 100, color: '#ffffff' });
describe('자동 관계선의 객체 우회 [SPEC-2.3][SPEC-3.1]', () => {
  it.each([
    [{ x: 0, y: 150 }, { x: 400, y: 150 }, true],
    [{ x: 400, y: 150 }, { x: 0, y: 150 }, true],
    [{ x: 150, y: 0 }, { x: 150, y: 400 }, true],
    [{ x: 0, y: 0 }, { x: 400, y: 400 }, true],
    [{ x: 0, y: 0 }, { x: 50, y: 50 }, false],
    [{ x: 0, y: 100 }, { x: 400, y: 100 }, false],
    [{ x: 100, y: 0 }, { x: 100, y: 400 }, false],
  ] as const)('선분과 상자 내부 교차를 판별한다: %j → %j', (a, b, hit) => {
    expect(crossesBox(a, b, box(100, 100))).toBe(hit);
  });

  it.each(['horizontal', 'vertical'] as const)('중간 상자를 꺾어서 피하고 위치는 변경하지 않는다: %s', direction => {
    const vertical = direction === 'vertical';
    const from = box(50, 50), to = box(vertical ? 50 : 650, vertical ? 650 : 50);
    const obstacle = box(vertical ? 50 : 350, vertical ? 350 : 50);
    const before = structuredClone(obstacle);
    const start = vertical ? { x: 100, y: 150 } : { x: 150, y: 100 };
    const end = vertical ? { x: 100, y: 650 } : { x: 650, y: 100 };
    const points = automaticRoute(start, end, from, to, [obstacle], '긴 관계 이름');
    expect(points.length).toBeGreaterThan(2);
    expect(points[0]).toEqual(start);
    expect(points.at(-1)).toEqual(end);
    for (let i = 1; i < points.length; i++) {
      expect(points[i].x === points[i - 1].x || points[i].y === points[i - 1].y).toBe(true);
      expect(crossesBox(points[i - 1], points[i], obstacle)).toBe(false);
    }
    expect(obstacle).toEqual(before);
  });

  it('방해물이 없는 선과 겹친 끝점의 우회 불가 입력은 기존 선을 유지한다', () => {
    const start = { x: 150, y: 100 }, end = { x: 650, y: 100 };
    expect(automaticRoute(start, end, box(50, 50), box(650, 50), [], '')).toEqual([start, end]);
    const same = box(50, 50);
    expect(automaticRoute({ x: 100, y: 100 }, { x: 110, y: 110 }, same, same, [], '')).toEqual([{ x: 100, y: 100 }, { x: 110, y: 110 }]);
  });

  it('자동 경로의 라벨은 긴 수평 구간 가운데에 놓는다', () => {
    expect(automaticLabelPosition([{ x: 0, y: 0 }, { x: 0, y: 500 }, { x: 200, y: 500 }])).toEqual({ x: 100, y: 500 });
    expect(automaticLabelPosition([{ x: 0, y: 0 }, { x: 0, y: 100 }])).toEqual({ x: 0, y: 50 });
  });

  it('자동 우회를 저장 꺾임점으로 취급하지 않고 수동 경로는 그대로 우선한다', () => {
    const doc: DiagramDocument = { source: '', layout: { A: box(50, 50), B: box(650, 50), C: box(350, 50) },
      model: { kind: 'class', nodes: [], relations: [{ id: 'r', from: 'A', to: 'B', connector: '-->', label: '연결' }] } };
    const automatic = canvasEdges(doc)[0];
    expect(automatic.automatic).toBe(true);
    expect(doc.source).toBe('');
    doc.source = writeRoute('', automatic.key, [{ x: 400, y: 400 }]);
    const manual = canvasEdges(doc)[0];
    expect(manual.automatic).toBe(false);
    expect(manual.points.slice(1, -1)).toEqual([{ x: 400, y: 400 }]);
  });
});
