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
