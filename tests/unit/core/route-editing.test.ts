import { describe, expect, it } from 'vitest';
import { writeRoute, writeRouteAnchors, writeSequenceOffset } from '../../../src/core/route-editing';
import { readRouteAnchors, readRoutes, readSequenceOffsets } from '../../../src/core/manual-routes';

describe('끝점 연결 위치 저장 [SPEC-2.3][SPEC-5.2]', () => {
  it('끝점만 변경해도 CRLF 원문·다른 경로·꺾임점·메시지 높이를 보존한다', () => {
    const source = 'classDiagram\r\nA --> B  \r\n%% 한글 메모';
    const prior = writeRoute(writeSequenceOffset(writeRoute(source, 'other', [{ x: 1, y: 2 }]), 'a', 40), 'a', [{ x: 200, y: 300 }]);
    const anchors = { start: { side: 'left', ratio: 0 } } satisfies Parameters<typeof writeRouteAnchors>[2];
    const saved = writeRouteAnchors(prior, 'a', anchors);
    expect(saved.startsWith(source)).toBe(true);
    expect(readRouteAnchors(saved).get('a')).toEqual(anchors);
    expect(readRoutes(saved).get('a')).toEqual([{ x: 200, y: 300 }]);
    expect(readRoutes(saved).get('other')).toEqual([{ x: 1, y: 2 }]);
    expect(readSequenceOffsets(saved).get('a')).toBe(40);
    expect(writeRouteAnchors(saved, 'a', anchors)).toBe(saved);
    expect(saved.match(/@se-uml-route/g)).toHaveLength(2);
    expect(readRouteAnchors(writeRouteAnchors(saved, 'a', {})).get('a')).toEqual({});
    expect(writeRouteAnchors(source, 'a', {})).toBe(source);
  });

  it('끝점만 있는 새 경로도 읽고 후속 꺾임점·높이 변경 시 유지한다', () => {
    const anchors = { end: { side: 'bottom', ratio: 1 } } satisfies Parameters<typeof writeRouteAnchors>[2];
    const saved = writeRouteAnchors('classDiagram\nA --> B', 'a', anchors);
    expect(readRoutes(saved).get('a')).toEqual([]);
    expect(readRouteAnchors(writeSequenceOffset(writeRoute(saved, 'a', [{ x: 3, y: 4 }]), 'a', 2)).get('a')).toEqual(anchors);
  });

  it.each([
    null, [], { start: null }, { start: { side: 'center', ratio: 0.5 } },
    { end: { side: 'right', ratio: -0.01 } }, { end: { side: 'top', ratio: 1.01 } },
    { start: { side: 'left', ratio: '0.5' } },
  ])('손상된 끝점 주석을 거부한다: %j', anchors => {
    const source = '%% @se-uml-route ' + JSON.stringify({ key: 'a', points: [], anchors });
    expect(() => readRouteAnchors(source)).toThrow('간선 경로 주석');
  });
});
