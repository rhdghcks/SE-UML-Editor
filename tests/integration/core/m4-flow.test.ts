import { expect, it } from 'vitest';
import { BasicMermaidParser } from '../../../src/adapters/basic-mermaid-parser';
import { GridLayout } from '../../../src/adapters/grid-layout';
import { DiagramStore } from '../../../src/core/diagram-store';
import { readLayoutMetadata } from '../../../src/core/layout-metadata';

it.each([
  ['classDiagram', 'class', 'class:A'],
  ['sequenceDiagram', 'participant', 'participant:A'],
])('merges positions and restores edit boundaries for %s [SPEC-3.1][SPEC-3.2][SPEC-5.3]', (header, keyword, id) => {
  const source = header + '\n' + keyword + ' A';
  const store = new DiagramStore(new BasicMermaidParser(), new GridLayout(), source);
  const stale = store.getPersistedSource();
  store.moveNode(id, 385, 124);
  const moved = store.getSnapshot();
  const typing = Symbol();
  store.updateSource(stale + '\n' + keyword + ' B', typing);
  store.updateSource(stale + '\n' + keyword + ' BC', typing);
  const edited = store.getSnapshot();
  expect(edited.error).toBeNull();
  expect(readLayoutMetadata(edited.source).layout?.[id]).toEqual(moved.layout[id]);
  expect(Object.keys(edited.layout)).toHaveLength(2);
  store.undo();
  expect(store.getSnapshot().source).toBe(moved.source);
  store.undo();
  expect(store.getSnapshot().source).toBe(source);
  store.redo();
  store.redo();
  expect(store.getSnapshot().source).toBe(edited.source);
});

it('keeps manual size and color when stale metadata returns and drops removed nodes [SPEC-3.1][SPEC-3.2]', () => {
  const store = new DiagramStore(new BasicMermaidParser(), new GridLayout(), 'classDiagram\nclass A\nclass B');
  store.moveNode('class:A', 301, 95);
  const stale = store.getPersistedSource();
  store.resizeNode('class:A', 310, 140);
  store.setNodeColor('class:A', '#ffeeaa');
  const box = store.getSnapshot().layout['class:A'];
  store.updateSource(stale.replace('class B', 'class C'));
  const edited = store.getSnapshot();
  expect(edited.error).toBeNull();
  expect(edited.layout['class:A']).toEqual(box);
  expect(readLayoutMetadata(edited.source).layout).toEqual(edited.layout);
  expect(edited.layout).not.toHaveProperty('class:B');
});

it('keeps A at (300,200) when B is added and removes B and its relation together [SPEC-3.1]', () => {
  const store = new DiagramStore(new BasicMermaidParser(), new GridLayout(), 'classDiagram\nclass A');
  store.moveNode('class:A', 300, 200);
  store.updateSource('classDiagram\nA --> B');
  const withB = store.getSnapshot();
  expect(withB.error).toBeNull();
  expect(withB.layout['class:B'].placement).toBe('auto');
  expect(withB.layout['class:A']).toMatchObject({ x: 300, y: 200, placement: 'manual' });
  expect(withB.model).toMatchObject({ relations: [{ from: 'class:A', to: 'class:B' }] });
  store.updateSource('classDiagram\nclass A');
  expect(store.getSnapshot().model).toMatchObject({ nodes: [{ id: 'class:A' }], relations: [] });
  expect(store.getSnapshot().layout).toEqual({ 'class:A': withB.layout['class:A'] });
});

it('grows an automatic class on member edits but preserves a manually sized box [SPEC-2.4][SPEC-3.1]', () => {
  const store = new DiagramStore(new BasicMermaidParser(), new GridLayout(), 'classDiagram\nclass A');
  const id = 'class:A';
  const before = store.getSnapshot().layout[id];
  const updated = 'classDiagram\nA : +int id\nA : +aVeryLongMethodNameThatMustFit()';
  store.updateSource(updated);
  const after = store.getSnapshot().layout[id];
  expect(after).toMatchObject({ x: before.x, y: before.y, height: 144, placement: 'auto' });
  expect(after.width).toBeGreaterThan(before.width);
  store.resizeNode(id, 200, 100);
  store.updateSource(updated + '\nA : +another()');
  expect(store.getSnapshot().layout[id]).toMatchObject({ width: 200, height: 100, placement: 'manual' });
});

it('limits automatic text growth at an existing neighbor [SPEC-2.4][SPEC-3.1]', () => {
  const store = new DiagramStore(new BasicMermaidParser(), new GridLayout(), 'classDiagram\nclass A\nclass B');
  const b = store.getSnapshot().layout['class:B'];
  store.updateSource('classDiagram\nclass A\nclass B\nA : +aVeryLongMethodNameThatMustFit()');
  const { layout } = store.getSnapshot();
  expect(layout['class:A'].x + layout['class:A'].width).toBe(b.x);
  expect(layout['class:B']).toEqual(b);
});
