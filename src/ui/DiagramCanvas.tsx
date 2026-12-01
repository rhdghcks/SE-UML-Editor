import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent } from 'react';
import type { DiagramDocument, NodeLayout } from '../core/types';
import type { BendPoint, RouteAnchors } from '../core/manual-routes';
import { canvasEdges, edgeLabelPosition, firstSequenceRow, nearestPoint, nearestBoxAnchor, sequenceFrames, sequenceLabelPosition, sequenceRowPositions, sequenceRows } from '../core/diagram-geometry';
import { CANVAS_FONT_SIZE, CLASS_HEADER_HEIGHT, MEMBER_ROW_HEIGHT, classTextHeight, estimateTextWidth } from '../core/canvas-text';
import type { CanvasEdge } from '../core/diagram-geometry';
import { writeRoute, writeSequenceOffset, writeRouteAnchors } from '../core/route-editing';
import type { EdgeStyle } from '../core/edge-style';
import { MAX_ZOOM, MIN_ZOOM, fitViewport, panViewport, zoomViewport } from './canvas-viewport';
import type { CanvasViewport } from './canvas-viewport';

interface Props {
  document: DiagramDocument;
  disabled: boolean;
  onMove(id: string, x: number, y: number): void;
  onResize(id: string, width: number, height: number): void;
  onRouteChange(key: string, points: BendPoint[], offsetY?: number, anchors?: RouteAnchors): void;
  onError(message: string): void;
  onInteractionStart(): () => void;
  snapNode(point: BendPoint, id: string): { position: BendPoint; guides?: Partial<BendPoint> };
  onChangeNodeColor(id: string, color: string): void;
}

type Preview = { kind: 'node'; id: string; box: NodeLayout; guides?: Partial<BendPoint> } |
{ kind: 'route'; key: string; points: BendPoint[]; offsetY?: number; anchors?: RouteAnchors };
interface Gesture {
  kind: 'node' | 'resize' | 'edge' | 'bend' | 'anchor';
  pointerId: number;
  start: BendPoint;
  document: DiagramDocument;
  id: string;
  box?: NodeLayout;
  edge?: CanvasEdge;
  bend?: number;
  endpoint?: 'start' | 'end';
  moved: boolean;
}
interface PanGesture {
  pointerId: number;
  start: BendPoint;
  view: CanvasViewport;
  document: DiagramDocument;
}

const COLORS = ['#000000', '#ffffff', '#e8eefb', '#dff2e5', '#fff0ce', '#f9dfdf', '#e9ddf7'];

export function DiagramCanvas({ document, disabled, onMove, onResize,
  onRouteChange, onError, onInteractionStart, snapNode, onChangeNodeColor }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const currentNode = selected ? document.layout[selected] : undefined;

  const svg = useRef<SVGSVGElement>(null);
  const world = useRef<SVGGElement>(null);
  const canvasId = useId().replace(/:/g, '');
  const gesture = useRef<Gesture | null>(null);
  const lastEdgeDrag = useRef<{ key: string; time: number; clicks: number } | null>(null);
  const pan = useRef<PanGesture | null>(null);
  const [panning, setPanning] = useState(false);
  const [viewport, setViewport] = useState<CanvasViewport>({ x: 0, y: 0, scale: 1 });
  const viewportRef = useRef(viewport);
  const [fitRequest, requestFit] = useState(0);
  const releaseInteraction = useRef<(() => void) | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const [selectedBend, setSelectedBend] = useState<number | null>(null);
  const validDocument = useRef(document);
  if (!disabled) validDocument.current = document;
  const shown = disabled ? validDocument.current : document;
  const { model, layout } = shown;
  const displayLayout = preview?.kind === 'node' ? { ...layout, [preview.id]: preview.box } : layout;
  let displaySource = preview?.kind === 'route' ? writeRoute(shown.source, preview.key, preview.points) : shown.source;
  if (preview?.kind === 'route' && preview.offsetY !== undefined) {
    displaySource = writeSequenceOffset(displaySource, preview.key, preview.offsetY);
  }
  if (preview?.kind === 'route' && preview.anchors !== undefined) {
    displaySource = writeRouteAnchors(displaySource, preview.key, preview.anchors);
  }
  const displayDocument = { ...shown, layout: displayLayout, source: displaySource };
  const edges = canvasEdges(displayDocument);
  const activeEdge = edges.find(edge => edge.key === selectedEdge);
  const nodes = model.kind === 'class' ? model.nodes : model.participants;
  const rows = model.kind === 'sequence' ? sequenceRows(model.steps) : [];
  const rowPositions = sequenceRowPositions(displayDocument);
  // Reserve space to the left without changing any persisted participant/message coordinates.
  // Use conservative Arial 32px character widths; the SVG export uses the same gutter.
  const frames = sequenceFrames(rows, rowPositions, displayLayout, edges);
  const savedEdges = preview ? canvasEdges(shown) : edges;
  const savedFrames = preview ? sequenceFrames(rows, sequenceRowPositions(shown), layout, savedEdges) : frames;
  const topGutter = Math.max(0, ...savedFrames.map(frame => 2 - frame.y),
    ...savedEdges.flatMap(edge => [...edge.points.map(p => 2 - p.y), ...(edge.label ? [44 - edgeLabelPosition(edge).y] : [])]));
  const labels = savedEdges.filter(edge => edge.label).map(edge => ({
    x: edgeLabelPosition(edge).x, halfWidth: estimateTextWidth(edge.label) / 2,
  }));
  const leftGutter = Math.max(0, ...savedFrames.map(frame => 2 - frame.x), ...labels.map(label => label.halfWidth + 16 - label.x),
    ...rows.flatMap((row, index) => {
      const label = sequenceLabelPosition(row, index, layout);
      return label ? [estimateTextWidth(row.text) + 16 - label.x] : [];
    }));
  // A fixed viewBox during a gesture prevents the coordinate system moving under the pointer.
  const points = savedEdges.flatMap(edge => edge.points);
  const width = Math.max(900, ...savedFrames.map(frame => frame.x + frame.width + 2), ...Object.values(layout).map(box => box.x + box.width + 60),
    ...points.map(p => p.x + 32), ...labels.map(label => label.x + label.halfWidth + 16)) + leftGutter;
  const worldHeight = Math.max(480, ...savedFrames.map(frame => frame.y + frame.height + 35), ...Object.values(layout).map(box => box.y + box.height + 100),
    ...points.map(p => p.y + 40), model.kind === 'sequence'
    ? (sequenceRowPositions(shown).at(-1) ?? firstSequenceRow(layout)) + 65 : 0);

  const height = worldHeight + topGutter;

  function releaseLayout() {
    const release = releaseInteraction.current;
    releaseInteraction.current = null;
    release?.();
  }
  function setView(view: CanvasViewport) { viewportRef.current = view; setViewport(view); }
  useLayoutEffect(() => {
    if (!fitRequest || !world.current) return;
    // Measure after cancelling a gesture has removed its temporary preview from the DOM.
    const element = world.current;
    const transform = element.getAttribute('transform');
    // Text metrics can vary slightly with zoom. Measure at the same transform each time.
    element.removeAttribute('transform');
    let bounds: DOMRect;
    try { bounds = element.getBBox(); }
    finally { if (transform !== null) element.setAttribute('transform', transform); }
    setView(fitViewport({ x: bounds.x + leftGutter, y: bounds.y + topGutter, width: bounds.width, height: bounds.height }, { width, height }));
  }, [fitRequest]);
  function cancel() {
    if (pan.current) setView(pan.current.view);
    pan.current = null; setPanning(false);
    gesture.current = null; setPreview(null); releaseLayout();
  }
  useEffect(() => {
    if (disabled || (gesture.current && gesture.current.document !== document) ||
      (pan.current && pan.current.document !== document)) cancel();
  }, [document, disabled]);
  useEffect(() => () => { gesture.current = null; pan.current = null; releaseLayout(); }, []);
  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      if (gesture.current || pan.current) return;
      const point = rootPoint(event.clientX, event.clientY);
      if (!point) return;
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element!.clientHeight : 1);
      setView(zoomViewport(viewportRef.current, point, Math.exp(-Math.max(-500, Math.min(500, delta)) * 0.0015)));
    }
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);
  useEffect(() => {
    if (!savedEdges.some(edge => edge.key === selectedEdge)) { setSelectedEdge(null); setSelectedBend(null); }
  }, [document, selectedEdge]);
  function safely(action: () => void) {
    try { action(); onError(''); }
    catch (error) { onError(error instanceof Error ? error.message : String(error)); }
  }
  function svgPoint(clientX: number, clientY: number): BendPoint | null {
    const matrix = world.current?.getScreenCTM();
    if (!matrix) return null;
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return Number.isFinite(point.x) && Number.isFinite(point.y) ? { x: point.x, y: point.y } : null;
  }
  function rootPoint(clientX: number, clientY: number): BendPoint | null {
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return null;
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return Number.isFinite(point.x) && Number.isFinite(point.y) ? { x: point.x, y: point.y } : null;
  }
  function beginPan(event: PointerEvent<SVGSVGElement>) {
    if (gesture.current || pan.current) return;
    const background = event.target === event.currentTarget ||
      (event.target instanceof SVGElement && event.target.classList.contains('canvas-background'));
    if (event.button !== 1 && !(event.button === 0 && background)) return;
    const start = rootPoint(event.clientX, event.clientY);
    if (!start) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    releaseInteraction.current = onInteractionStart();
    pan.current = { pointerId: event.pointerId, start, view: viewportRef.current, document };
    setPanning(true); setSelectedEdge(null); setSelectedBend(null);
  }
  function zoom(factor: number) {
    if (gesture.current || pan.current) return;
    setView(zoomViewport(viewportRef.current, { x: width / 2, y: height / 2 }, factor));
  }
  function begin(event: PointerEvent<SVGElement>, data: Omit<Gesture, 'pointerId' | 'start' | 'document' | 'moved'>) {
    if (disabled || event.button !== 0 || gesture.current || pan.current) return;
    const start = svgPoint(event.clientX, event.clientY);
    if (!start) return;
    event.stopPropagation(); event.preventDefault();
    svg.current?.focus({ preventScroll: true });
    // A class line drag inserts one bend only when the route is straight. Sequence line drags remain vertical.
    if (data.kind === 'edge' || data.kind === 'anchor') setSelected(null);
    // Keep click/double-click targeted at the line, rather than retargeting them to its group.
    const capture = event.target instanceof SVGElement ? event.target : event.currentTarget;
    capture.setPointerCapture(event.pointerId);
    releaseInteraction.current = onInteractionStart();
    gesture.current = { ...data, start, pointerId: event.pointerId, document, moved: false };
    if (data.kind === 'node' || data.kind === 'resize') {
      setSelected(data.id); setSelectedEdge(null); setSelectedBend(null);
    } else { setSelectedEdge(data.id); setSelectedBend(data.bend ?? null); }
  }
  function calculate(current: Gesture, point: BendPoint): Preview {
    const dx = point.x - current.start.x, dy = point.y - current.start.y;
    if (current.kind === 'node' && current.box) {
      const requested = {
        x: Math.round(Math.max(0, current.box.x + dx)),
        y: Math.round(Math.max(0, current.box.y + dy))
      };
      const { position, guides } = snapNode(requested, current.id);
      return { kind: 'node', id: current.id, box: { ...current.box, ...position }, guides };
    }
    if (current.kind === 'resize' && current.box) {
      return {
        kind: 'node', id: current.id, box: {
          ...current.box,
          width: Math.round(Math.max(80, current.box.width + dx)),
          height: Math.round(Math.max(55, current.box.height + dy))
        }
      };
    }
    const edge = current.edge!;
    let bends = edge.automatic ? [] : edge.points.slice(1, -1).map(p => ({ ...p }));
    if (current.kind === 'anchor' && current.endpoint) {
      const box = current.document.layout[current.endpoint === 'start' ? edge.from : edge.to];
      return { kind: 'route', key: edge.key, points: bends,
        anchors: { ...edge.anchors, [current.endpoint]: nearestBoxAnchor(box, point) } };
    }
    if (current.kind === 'edge' && !edge.sequence && bends.length === 0) {
      // Project the grabbed point onto the original segment, then apply the drag delta once.
      const grabbed = edge.points.slice(1).map((p, i) => nearestPoint(current.start, edge.points[i], p))
        .reduce((best, p) => Math.hypot(p.x - current.start.x, p.y - current.start.y) <
          Math.hypot(best.x - current.start.x, best.y - current.start.y) ? p : best);
      return { kind: 'route', key: edge.key, points: [{ x: Math.max(0, grabbed.x + dx), y: Math.max(0, grabbed.y + dy) }] };
    }
    if (current.kind === 'edge' && edge.sequence) {
      const delta = Math.max(Math.round(edge.points[0].y + dy) - edge.points[0].y, edge.sequence.minY - edge.points[0].y,
        bends.length ? -Math.min(...bends.map(point => point.y)) : -Infinity);
      return {
        kind: 'route', key: edge.key, points: bends.map(p => ({ x: p.x, y: p.y + delta })),
        offsetY: delta === 0 ? undefined : edge.sequence.offsetY + delta
      };
    }
    if (current.kind === 'bend' && current.bend !== undefined) {
      bends[current.bend] = { x: Math.max(0, bends[current.bend].x + dx), y: Math.max(0, bends[current.bend].y + dy) };
    } else {
      const offsetX = Math.max(dx, -Math.min(...bends.map(p => p.x)));
      const offsetY = Math.max(dy, -Math.min(...bends.map(p => p.y)));
      bends = bends.map(p => ({ x: p.x + offsetX, y: p.y + offsetY }));
    }
    return { kind: 'route', key: edge.key, points: bends };
  }
  function move(event: PointerEvent<SVGSVGElement>) {
    const movingView = pan.current;
    if (movingView?.pointerId === event.pointerId) {
      const point = rootPoint(event.clientX, event.clientY);
      if (point) setView(panViewport(movingView.view, { x: point.x - movingView.start.x, y: point.y - movingView.start.y }));
      return;
    }
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (disabled || current.document !== document) { cancel(); return; }
    safely(() => {
      const point = svgPoint(event.clientX, event.clientY);
      if (!point) return;
      current.moved ||= (current.kind === 'edge' && current.edge?.sequence
        ? Math.abs(point.y - current.start.y) : Math.hypot(point.x - current.start.x, point.y - current.start.y)) > 0.5;
      if (current.moved) setPreview(calculate(current, point));
    });
  }
  function finish(event: PointerEvent<SVGSVGElement>) {
    const movingView = pan.current;
    if (movingView?.pointerId === event.pointerId) {
      const point = rootPoint(event.clientX, event.clientY);
      if (point) setView(panViewport(movingView.view, { x: point.x - movingView.start.x, y: point.y - movingView.start.y }));
      pan.current = null; setPanning(false); releaseLayout(); return;
    }
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    try {
      if (disabled || current.document !== document) return;
      safely(() => {
        const point = svgPoint(event.clientX, event.clientY);
        if (!point) return;
        if (!current.moved && (current.kind === 'edge' && current.edge?.sequence
          ? Math.abs(point.y - current.start.y) : Math.hypot(point.x - current.start.x, point.y - current.start.y)) <= 0.5) {
          const last = lastEdgeDrag.current;
          if (current.kind === 'edge' && last?.key === current.id) last.clicks++;
          return;
        }
        const result = calculate(current, point);
        if (result.kind === 'route') {
          lastEdgeDrag.current = { key: result.key, time: performance.now(), clicks: 0 };
          if (result.offsetY === undefined && result.anchors === undefined && JSON.stringify(result.points) === JSON.stringify(current.edge?.points.slice(1, -1))) return;
          onRouteChange(result.key, result.points, result.offsetY, result.anchors);
        }
        else if (current.kind === 'resize') onResize(result.id, result.box.width, result.box.height);
        else if (result.box.x !== current.box?.x || result.box.y !== current.box?.y) onMove(result.id, result.box.x, result.box.y);
      });
    } finally { cancel(); }
  }
  function addBend(edge: CanvasEdge, point: BendPoint) {
    const bends = edge.automatic ? [] : edge.points.slice(1, -1).map(p => ({ ...p }));
    let index = 0, best = Infinity, added = edge.points[0];
    for (let i = 1; i < edge.points.length; i++) {
      const a = edge.points[i - 1], b = edge.points[i];
      const candidate = nearestPoint(point, a, b);
      const score = Math.hypot(candidate.x - point.x, candidate.y - point.y);
      if (score < best) { best = score; index = i - 1; added = candidate; }
    }
    // A double-click on an existing bend must not create a coincident point.
    const existing = bends.findIndex(p => Math.hypot(p.x - added.x, p.y - added.y) < 1);
    if (existing >= 0) { setSelectedBend(existing); return; }
    if (edge.automatic) index = 0;
    bends.splice(index, 0, added);
    safely(() => onRouteChange(edge.key, bends)); setSelectedBend(index);
  }
  function deleteBend() {
    if (!activeEdge || activeEdge.automatic || selectedBend === null) return;
    const bends = activeEdge.points.slice(1, -1); bends.splice(selectedBend, 1);
    safely(() => onRouteChange(activeEdge.key, bends)); setSelectedBend(null);
  }
  function fitText() {
    const node = nodes.find(item => item.id === selected);
    if (!node) return;
    const element = svg.current?.querySelector(`[data-node-id="${CSS.escape(node.id)}"]`);
    const lengths = [...(element?.querySelectorAll<SVGTextElement>('text[data-content]') ?? [])].map(text => text.getComputedTextLength());
    const count = node.kind === 'class' ? node.attributes.length + node.methods.length : 0;
    safely(() => onResize(node.id, Math.ceil(Math.max(100, ...lengths.map(length => length + 24))),
      node.kind === 'class' ? classTextHeight(count) : 70));
  }

  function drawAllActivations() {
    if (model.kind !== 'sequence') return null;

    //activation 데이터
    const activations: {
      target: string;
      start: number;
      end: number;
      xStack: number;
    }[] = [];

    //참여자가 activate한 행 번호를 추가
    //deactivate 발생시 행 번호 pop, y 좌표를 계산해 그리기
    const indexStacks = new Map<string, number[]>();
    for (const participant of model.participants) {
      indexStacks.set(participant.id, []);
    }

    rows.forEach((row, index) => {
      if (row.kind === 'activation') {
        const stack = indexStacks.get(row.target!);
        if (!stack) return;

        if (row.action === 'activate') {
          stack.push(index);
        }
        else {
          const startIndex = stack.pop()!;
          if (startIndex === undefined) return;
          activations.push({
            target: row.target!,
            start: startIndex,
            end: index,
            xStack: stack.length
          })
        }
      }
    })

    return activations.slice().reverse().map((activation, index) => {
      const box = displayLayout[activation.target];
      if (!box) return null;

      const x = box.x + box.width / 2 - 5 + activation.xStack * 8;

      const y = activation.start >= 0 ? rowPositions[activation.start] : box.y + box.height / 2

      const afterY = activation.end < rowPositions.length ? rowPositions[activation.end] : worldHeight - 35

      const h = afterY - y;
      return (
        <rect
          key={`${activation.target}-activate-${index}`}
          x={x}
          y={y}
          width={10}
          height={h}
          fill="white"
          stroke="#596579"
          strokeWidth="1.5"
        />
      );
    });
  }


  //엣지 끝의 마커 형식
  const MARKER_PATHS = {
    arrow: 'M 0 0 L 10 5 L 0 10',
    triangle: 'M 0 0 L 10 5 L 0 10 z',
    diamond: 'M 0 5 L 5 0 L 10 5 L 5 10 z',
    cross: 'M 2 1 L 10 9 M 2 9 L 10 1',
  } as const;

  const MARKERS = {
    none: undefined,
    arrow: 'arrow',
    cross: 'cross',
    triangleEmpty: 'triangle-empty',
    triangleFilled: 'triangle-filled',
    diamondEmpty: 'diamond-empty',
    diamondFilled: 'diamond-filled',
  } as const;

  function createMarker(
    id: string,
    path: string,
    filled: 'fill' | 'clear' | 'none'
  ) {
    return (
      <marker
        id={`${canvasId}-${id}`}
        viewBox="0 0 10 10"
        refX="10"
        refY="5"
        markerWidth="7"
        markerHeight="7"
        orient="auto-start-reverse"
      >
        <path
          d={path}
          fill={
            filled === 'fill' ? '#596579' :
              filled === 'clear' ? 'white' :
                'none'
          }
          stroke="#596579"
          strokeWidth={1.2}
        />
      </marker>
    );
  }

  function getMarkerId(style: EdgeStyle) {
    switch (style.marker) {
      case 'none':
        return MARKERS.none;

      case 'arrow':
        return MARKERS.arrow;
      case 'cross':
        return MARKERS.cross;

      case 'triangle':
        return style.markerFill
          ? MARKERS.triangleFilled
          : MARKERS.triangleEmpty;

      case 'diamond':
        return style.markerFill
          ? MARKERS.diamondFilled
          : MARKERS.diamondEmpty;
    }
  }

  //엣지 그리기
  function drawEdge(edge: CanvasEdge) {
    //label : 꺾임점중 이름을 띄울 위치
    const label = edgeLabelPosition(edge);

    //꺾임점들의 좌표들를 polyline에 맞는 문법으로 변환
    const pointString = edge.points.map(p => `${p.x},${p.y}`).join(' ');

    //더블클릭(꺾임점 생성) 동작 인식 함수
    const doubleClickLine = (event: ReactMouseEvent<SVGGElement>) => {
      if (disabled || !(event.target instanceof SVGElement) ||
        !(event.target.classList.contains('edge-hit') || event.target.classList.contains('edge-line'))) return;
      event.stopPropagation();
      // Browsers may emit a double-click after a drag plus a click. Never insert another bend in that gesture.
      const last = lastEdgeDrag.current;
      if (event.detail > 0 && last?.key === edge.key && last.clicks < 2 && performance.now() - last.time < 450) return;
      lastEdgeDrag.current = null;
      const point = svgPoint(event.clientX, event.clientY);
      if (point) addBend(edge, point);
    };

    //끝점 형태 정의를 url로 전환
    const markerURL = edge.style.marker === 'none' ? undefined : `url(#${canvasId}-${getMarkerId(edge.style)})`;

    return (
      <g key={edge.key} data-route-key={edge.key} className="canvas-edge"
        onPointerDown={event => begin(event, { kind: 'edge', id: edge.key, edge })} onDoubleClick={doubleClickLine}>

        {/* 이름 텍스트 */}
        <text x={label.x} y={label.y - 10} textAnchor="middle" pointerEvents="none">{edge.label}</text>

        {/* 클릭 감지용 선 */}
        <polyline className="edge-hit"
          points={pointString}
          fill="none"
          stroke="transparent" strokeWidth="14" />

        {/* 실제 보이는 선 */}
        <polyline className="edge-line"
          points={pointString}
          fill="none"
          stroke={selectedEdge === edge.key ? '#3367d6' : '#596579'}
          strokeWidth="2"
          strokeDasharray={edge.style.type == 'dashed' ? "6 5" : undefined}
          {...(edge.style.markerPosition === 'start'
            ? { markerStart: markerURL }
            : { markerEnd: markerURL })} />



        {/* 꺾임점 */}
        {selectedEdge === edge.key && !edge.automatic && edge.points.slice(1, -1).map((point, index) =>
          <circle key={index} className="bend-handle" aria-label={`꺾임점 ${index + 1}`} cx={point.x} cy={point.y} r="7"
            fill={selectedBend === index ? '#ffbd59' : 'white'} stroke="#3367d6" strokeWidth="2"
            onPointerDown={event => begin(event, { kind: 'bend', id: edge.key, edge, bend: index })}
            onDoubleClick={event => event.stopPropagation()} />)}
      </g>);
  }

  return (
    <div className="canvas-editor">
      <div className="canvas-tools">
        <span>휠: 확대·축소 · 빈 공간 드래그: 화면 이동 · 클래스 선 드래그: 꺾기 · 시퀀스 선 드래그: 위아래 이동 · 더블클릭: 꺾임점 추가 · 끝점 드래그: 연결 위치 변경 · Esc: 취소</span>
        <button aria-label="캔버스 축소" disabled={viewport.scale <= MIN_ZOOM} onClick={() => zoom(1 / 1.2)}>−</button>
        <output className="canvas-zoom" aria-label="캔버스 배율">{Math.round(viewport.scale * 100)}%</output>
        <button aria-label="캔버스 확대" disabled={viewport.scale >= MAX_ZOOM} onClick={() => zoom(1.2)}>+</button>
        <button onClick={() => { cancel(); requestFit(value => value + 1); }}>보기 초기화</button>
        <button disabled={disabled || !selected || Boolean(selectedEdge)} onClick={fitText}>텍스트에 맞추기</button>
        <button disabled={disabled || !activeEdge || activeEdge.automatic || selectedBend === null} onClick={deleteBend}>꺾임점 삭제</button>
        <button disabled={disabled || !activeEdge || ((activeEdge.automatic || activeEdge.points.length === 2) && !activeEdge.sequence?.storedOffsetY && !activeEdge.anchors?.start && !activeEdge.anchors?.end)}
          onClick={() => activeEdge && safely(() => {
            onRouteChange(activeEdge.key, [], activeEdge.sequence ? 0 : undefined, {}); setSelectedBend(null);
          })}>경로 초기화</button>
      </div>

      <svg ref={svg} className={panning ? 'diagram-svg is-panning' : 'diagram-svg'} tabIndex={0} aria-label="다이어그램 편집 캔버스"
        viewBox={`0 0 ${width} ${height}`} onPointerDown={beginPan} onPointerMove={move} onPointerUp={finish}
        onPointerCancel={event => { if (gesture.current?.pointerId === event.pointerId || pan.current?.pointerId === event.pointerId) cancel(); }}
        onLostPointerCapture={event => { if (gesture.current?.pointerId === event.pointerId || pan.current?.pointerId === event.pointerId) cancel(); }}
        onKeyDown={event => {
          if (event.key === 'Escape') { event.preventDefault(); cancel(); }
          if (!disabled && event.key === 'Delete' && selectedBend !== null) { event.preventDefault(); deleteBend(); }
        }}>
        <defs>
          {createMarker(MARKERS.arrow, MARKER_PATHS.arrow, 'none')}
          {createMarker(MARKERS.cross, MARKER_PATHS.cross, 'none')}
          {createMarker(MARKERS.triangleEmpty, MARKER_PATHS.triangle, 'clear')}
          {createMarker(MARKERS.triangleFilled, MARKER_PATHS.triangle, 'fill')}
          {createMarker(MARKERS.diamondEmpty, MARKER_PATHS.diamond, 'clear')}
          {createMarker(MARKERS.diamondFilled, MARKER_PATHS.diamond, 'fill')}
        </defs>
        <rect className="canvas-background" width={width} height={height} fill="white" />

        <g ref={world} className="canvas-world" fontFamily="Arial, sans-serif" fontSize={CANVAS_FONT_SIZE} transform={`translate(${viewport.x + leftGutter * viewport.scale} ${viewport.y + topGutter * viewport.scale}) scale(${viewport.scale})`}>

          {/* 시퀸스 다이어그램 participant 줄 */}
          {model.kind === 'sequence' && model.participants.map(participant => {
            const box = displayLayout[participant.id];
            return box && <line key={participant.id} x1={box.x + box.width / 2} y1={box.y + box.height}
              x2={box.x + box.width / 2} y2={worldHeight - 35} stroke="#9da7b6" strokeDasharray="6 5" pointerEvents="none" />;
          })}

          {frames.map(frame =>
            <g key={frame.id} className="sequence-frame" pointerEvents="none" fill="none" stroke="#9da7b6">
              <rect x={frame.x} y={frame.y} width={frame.width} height={frame.height} />
              {frame.dividers.map(y => <line key={y} x1={frame.x} x2={frame.x + frame.width}
                y1={y} y2={y} strokeDasharray="5 4" />)}
            </g>)}

          {/* Activation*/}
          {drawAllActivations()}

          {/* 모든 관계선 */}
          {edges.map(edge => drawEdge(edge))}


          {/* 시퀸스 다이어그램의 라벨(좌측 텍스트) */}
          {model.kind === 'sequence' && rows.map((row, index) => {
            const label = sequenceLabelPosition(row, index, displayLayout, rowPositions[index]);
            return label && <text key={row.id} className="sequence-annotation"
              data-sequence-row-id={row.id}
              data-target-id={row.target}
              x={label.x} y={label.y}
              textAnchor={label.textAnchor}
              pointerEvents="none">
              {row.text}
            </text>;
          })}

          {preview?.kind === 'node' && preview.guides &&
            <g className="snap-guides" stroke="#3367d6" strokeDasharray="4 3" pointerEvents="none">
              {preview.guides.x !== undefined && <line x1={preview.guides.x} x2={preview.guides.x} y1={0} y2={height} />}
              {preview.guides.y !== undefined && <line y1={preview.guides.y} y2={preview.guides.y} x1={0} x2={width} />}
            </g>}
          {/* 모든 노드 */}
          {nodes.map((node, index) => {
            const box = displayLayout[node.id];
            if (!box) return null;
            const active = selected === node.id && !selectedEdge;
            const details = node.kind === 'class' ? [...node.attributes, ...node.methods] : [];
            const clipId = `${canvasId}-node-${index}`;
            const foreground = box.color === '#000000' ? 'white' : '#253149';
            return <g key={node.id} data-node-id={node.id} className={disabled ? 'canvas-node disabled' : 'canvas-node'}
              onPointerDown={event => begin(event, { kind: 'node', id: node.id, box: layout[node.id] })}>
              <rect className="node-box" x={box.x} y={box.y} width={box.width} height={box.height} rx="4"
                fill={box.color} stroke={active ? '#3367d6' : '#526078'} strokeWidth={active ? 3 : 1.5} />
              <clipPath id={clipId}><path d={`M${box.x + 4},${box.y + 4}h${Math.max(1, box.width - 8)}v${Math.max(1, box.height - 8)}h${-Math.max(1, box.width - 8)}z`} /></clipPath>
              <g clipPath={`url(#${clipId})`} pointerEvents="none">
                <text data-content x={box.x + box.width / 2} y={box.y + 37} textAnchor="middle" fontWeight="600" fill={foreground}>
                  {node.kind === 'class' ? node.name : node.displayName}</text>
                {node.kind === 'class' && <>
                  <line x1={box.x} y1={box.y + CLASS_HEADER_HEIGHT} x2={box.x + box.width} y2={box.y + CLASS_HEADER_HEIGHT} stroke="#9da7b6" />
                  {node.attributes.length > 0 && node.methods.length > 0 &&
                    <line className="member-divider" x1={box.x + 4} x2={box.x + box.width - 4}
                      y1={box.y + CLASS_HEADER_HEIGHT + node.attributes.length * MEMBER_ROW_HEIGHT} y2={box.y + CLASS_HEADER_HEIGHT + node.attributes.length * MEMBER_ROW_HEIGHT}
                      stroke="#9da7b6" />}
                  {details.map((line, i) => <text data-content key={i} x={box.x + 12} y={box.y + CLASS_HEADER_HEIGHT + 32 + i * MEMBER_ROW_HEIGHT} fill={foreground}>{line}</text>)}
                </>}
              </g>
              {active && !disabled && <path className="resize-handle" aria-label={`${node.name} 크기 조절`}
                d={`M${box.x + box.width - 12},${box.y + box.height - 12}h12v12h-12z`} fill="#3367d6"
                onPointerDown={event => begin(event, { kind: 'resize', id: node.id, box: layout[node.id] })} />}
            </g>;
          })}
          {/* Draw endpoints above the node borders so the handles receive pointer events. */}
          {!disabled && activeEdge && !activeEdge.sequence && (['start', 'end'] as const).map(endpoint => {
            const point = endpoint === 'start' ? activeEdge.points[0] : activeEdge.points.at(-1)!;
            return <circle key={endpoint} className="endpoint-handle" data-endpoint={endpoint}
              aria-label={endpoint === 'start' ? '간선 시작점' : '간선 도착점'} cx={point.x} cy={point.y} r="7"
              fill="white" stroke="#3367d6" strokeWidth="2" style={{ cursor: 'grab' }}
              onPointerDown={event => begin(event, { kind: 'anchor', id: activeEdge.key, edge: activeEdge, endpoint })}
              onDoubleClick={event => event.stopPropagation()} />;
          })}
        </g>
      </svg>
      <div className="selection-bar">
        {selected && currentNode ? <>
          <span>선택: {selected}</span>
          <span>색상</span>
          {COLORS.map((color) => <button key={color} className="swatch"
            title={color} style={{ backgroundColor: color }} disabled={disabled}
            onClick={() => onChangeNodeColor(selected, color)} />)}
        </> : <span>노드를 선택하면 색상을 바꿀 수 있습니다.</span>}
      </div>
    </div>
  );
}
