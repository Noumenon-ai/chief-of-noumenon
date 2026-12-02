// Whether the software keyboard is covering part of the screen, judged from the visual viewport.
// A browser toolbar hiding or showing changes the height by a little; a keyboard takes a third or more.
export function keyboardOpen(visibleHeight: number, windowHeight: number): boolean {
  if (!(visibleHeight > 0) || !(windowHeight > 0)) return false;
  return windowHeight - visibleHeight > 150 && visibleHeight / windowHeight < 0.75;
}
