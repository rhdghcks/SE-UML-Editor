import type { ClassDiagram, LayoutMap } from '../core/types';
import { estimateTextWidth } from '../core/canvas-text';

export async function arrangeClasses(model: ClassDiagram, boxes: LayoutMap, added: string[]): Promise<LayoutMap> {
  const { default: ELK } = await import('elkjs/lib/elk.bundled.js');
  const graph = await new ELK().layout({
    id: 'diagram',
    layoutOptions: { 'elk.algorithm': 'layered',
      'elk.direction': model.relations.some(edge => ['<|--', '--|>', '..|>'].includes(edge.connector)) ? 'DOWN' : 'RIGHT',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.layered.spacing.nodeNodeBetweenLayers': '100', 'elk.spacing.nodeNode': '60',
      'elk.spacing.componentComponent': '80' },
    children: model.nodes.map(({ id }) => ({ id, width: boxes[id].width, height: boxes[id].height })),
    edges: model.relations.map(({ id, from, to, connector, label }) => ({ id,
      // The Mermaid arrow points to the parent; layout ranks run parent → child.
      sources: [connector === '--|>' || connector === '..|>' ? to : from],
      targets: [connector === '--|>' || connector === '..|>' ? from : to],
      labels: label ? [{ text: label, width: estimateTextWidth(label) + 24, height: 44 }] : [],
    })),
  });
  const pending = new Set(added);
  const components: string[][] = [], visited = new Set<string>();
  for (const { id } of model.nodes) {
    if (visited.has(id)) continue;
    const group = new Set([id]);
    for (const next of group) for (const edge of model.relations) {
      if (edge.from === next) group.add(edge.to);
      if (edge.to === next) group.add(edge.from);
    }
    for (const next of group) visited.add(next);
    components.push([...group]);
  }
  const elkNodes = new Map((graph.children ?? []).map(node => [node.id, node]));
  const groups = components.map(ids => ids.map(id => elkNodes.get(id)!));
  const bounds = groups.map(nodes => ({
    x: Math.min(...nodes.map(n => n.x ?? 0)), y: Math.min(...nodes.map(n => n.y ?? 0)),
    right: Math.max(...nodes.map(n => (n.x ?? 0) + n.width!)),
    bottom: Math.max(...nodes.map(n => (n.y ?? 0) + n.height!)),
  }));
  const columns = Math.ceil(Math.sqrt(groups.length));
  const cellWidth = Math.max(0, ...bounds.map(b => b.right - b.x)) + 100;
  const cellHeight = Math.max(0, ...bounds.map(b => b.bottom - b.y)) + 100;
  groups.forEach((nodes, index) => nodes.forEach(node => {
    node.x = (node.x ?? 0) - bounds[index].x + index % columns * cellWidth;
    node.y = (node.y ?? 0) - bounds[index].y + Math.floor(index / columns) * cellHeight;
  }));
  const occupied = Object.entries(boxes).filter(([id]) => !pending.has(id)).map(([, box]) => box);
  const result = { ...boxes };
  const positions = new Map((graph.children ?? []).map(node => [node.id, node]));
  for (const node of graph.children ?? []) {
    if (!pending.has(node.id)) continue;
    // Translate each connected component to its existing neighbours, instead of
    // placing additions near the origin after the user moved the original diagram.
    const connected = new Set([node.id]);
    for (const id of connected) for (const edge of model.relations) {
      if (edge.from === id) connected.add(edge.to);
      if (edge.to === id) connected.add(edge.from);
    }
    const fixed = [...connected].filter(id => !pending.has(id));
    const shift = fixed.reduce((sum, id) => ({
      x: sum.x + boxes[id].x - (positions.get(id)?.x ?? 0),
      y: sum.y + boxes[id].y - (positions.get(id)?.y ?? 0),
    }), { x: 0, y: 0 });
    const box = { ...boxes[node.id],
      x: Math.max(48, (node.x ?? 0) + (fixed.length ? shift.x / fixed.length : 48)),
      y: Math.max(48, (node.y ?? 0) + (fixed.length ? shift.y / fixed.length : 48)) };
    const preferred = { x: box.x, y: box.y };
    const xs = [box.x, ...occupied.flatMap(other => [other.x - box.width - 32, other.x + other.width + 32])];
    const ys = [box.y, ...occupied.flatMap(other => [other.y - box.height - 32, other.y + other.height + 32])];
    const candidates = xs.flatMap(x => ys.map(y => ({ x, y }))).filter(p => p.x >= 48 && p.y >= 48);
    candidates.sort((a, b) => Math.abs(a.x - preferred.x) + Math.abs(a.y - preferred.y) -
      Math.abs(b.x - preferred.x) - Math.abs(b.y - preferred.y));
    const free = candidates.find(p => occupied.every(other =>
      p.x + box.width + 24 <= other.x || p.x >= other.x + other.width + 24 ||
      p.y + box.height + 24 <= other.y || p.y >= other.y + other.height + 24));
    if (free) Object.assign(box, free);
    result[node.id] = box;
    occupied.push(box);
  }
  return result;
}
