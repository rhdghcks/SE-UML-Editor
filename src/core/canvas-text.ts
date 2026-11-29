import type { ClassNode, Participant } from './types';

/** Diagram measurements use SVG user units so saved images and the editor use the same scale. */
export const CANVAS_FONT_SIZE = 32;
export const MEMBER_ROW_HEIGHT = 42;
export const CLASS_HEADER_HEIGHT = 52;

export function classTextHeight(memberCount: number) {
  return Math.max(75, CLASS_HEADER_HEIGHT + memberCount * MEMBER_ROW_HEIGHT + 8);
}

/** Conservative Arial glyph widths for sizing before a browser can measure the SVG. */
export function estimateTextWidth(text: string) {
  return Array.from(text).reduce((width, char) => width + (
    /[ilI.,:;!'| ]/.test(char) ? 12 : /[ftr()\[\]]/.test(char) ? 16 :
    /[WMm@%]/.test(char) ? 34 : /[A-Zw]/.test(char) ? 28 : char.charCodeAt(0) > 127 ? 40 : 22
  ), 0);
}

export function nodeTextSize(node: ClassNode | Participant) {
  if (node.kind === 'participant') {
    return { width: Math.max(170, estimateTextWidth(node.displayName) + 24), height: 70 };
  }
  let width = Math.max(190, estimateTextWidth(node.name) + 24);
  for (const member of [...node.attributes, ...node.methods]) {
    width = Math.max(width, estimateTextWidth(member) + 24);
  }
  return { width, height: Math.max(112, classTextHeight(node.attributes.length + node.methods.length)) };
}
