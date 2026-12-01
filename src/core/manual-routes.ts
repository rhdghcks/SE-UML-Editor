import type { ClassRelation } from './types';

const marker = '%% @se-uml-route ';
export interface BendPoint { x: number; y: number }
export type ManualRoutes = Map<string, BendPoint[]>;

/** Relative coordinates keep the connection attached when its class is moved or resized. */
export type BoxAnchor = { side: 'left' | 'right' | 'top' | 'bottom'; ratio: number };
export interface RouteAnchors { start?: BoxAnchor; end?: BoxAnchor }
function validAnchor(anchor: BoxAnchor | undefined) {
  return anchor === undefined || (anchor && ['left', 'right', 'top', 'bottom'].includes(anchor.side) &&
    Number.isFinite(anchor.ratio) && anchor.ratio >= 0 && anchor.ratio <= 1);
}

// 관계 배열 전체의 순번 대신 같은 양 끝점·종류 안의 순번을 사용한다.
export function routeKeys(relations: ClassRelation[]) {
  const counts = new Map<string, number>();
  return relations.map(edge => {
    const tuple = [edge.from, edge.connector, edge.to];
    const family = JSON.stringify(tuple);
    const index = counts.get(family) ?? 0;
    counts.set(family, index + 1);
    return JSON.stringify([...tuple, index]);
  });
}

interface RouteEntry { points: BendPoint[]; offsetY?: number; anchors?: RouteAnchors }

function readRouteEntries(source: string): Map<string, RouteEntry> {
  const routes = new Map<string, RouteEntry>();
  for (const line of source.split(/\r?\n/)) {
    if (!line.trimStart().startsWith(marker)) continue;
    const data = JSON.parse(line.trimStart().slice(marker.length));
    if (!data || typeof data.key !== 'string' || routes.has(data.key) ||
        !Array.isArray(data.points) || !data.points.every((p: BendPoint) =>
          p && Number.isFinite(p.x) && Number.isFinite(p.y)) ||
        (data.offsetY !== undefined && !Number.isFinite(data.offsetY)) ||
        (data.anchors !== undefined && (!data.anchors || typeof data.anchors !== 'object' || Array.isArray(data.anchors) ||
          !validAnchor(data.anchors.start) || !validAnchor(data.anchors.end)))) {
      throw new Error('간선 경로 주석의 키 또는 좌표가 올바르지 않습니다.');
    }
    routes.set(data.key, { points: data.points, offsetY: data.offsetY, anchors: data.anchors });
  }
  return routes;
}

export function readRoutes(source: string): ManualRoutes {
  return new Map([...readRouteEntries(source)].map(([key, entry]) => [key, entry.points]));
}

export function readRouteAnchors(source: string): Map<string, RouteAnchors> {
  const anchors = new Map<string, RouteAnchors>();
  for (const [key, entry] of readRouteEntries(source)) {
    if (entry.anchors !== undefined) anchors.set(key, entry.anchors);
  }
  return anchors;
}

/** Optional sequence-message height; old route comments have an implicit zero offset. */
export function readSequenceOffsets(source: string): Map<string, number> {
  const offsets = new Map<string, number>();
  for (const [key, entry] of readRouteEntries(source)) {
    if (entry.offsetY !== undefined) offsets.set(key, entry.offsetY);
  }
  return offsets;
}

export function mergeRoutes(source: string, previous: string, relations: ClassRelation[]) {
  const incoming = readRouteEntries(source);
  const prior = readRouteEntries(previous);
  for (const key of routeKeys(relations)) {
    if (!incoming.has(key) && prior.has(key)) {
      source += '\n' + marker + JSON.stringify({ key, ...prior.get(key) });
    }
  }
  return source;
}
