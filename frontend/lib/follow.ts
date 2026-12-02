// When a conversation keeps to its newest message, and when it offers the way back to it.
// Pure rules behind the scroll handler of the transcript.

export const STICK_DISTANCE_PX = 80;

// Whether the view still follows the newest message after a scroll event.
// `distance` is how far the view is from the end. Near the end it follows. Far from
// the end it stops following only when the person moved up: a greeting or a message
// that grew, or a view that shrank (a keyboard, an approval sheet), leaves the position
// where it was and must not count as scrolling away.
export function followsAfterScroll(following: boolean, previousTop: number, top: number, distance: number): boolean {
  if (distance < STICK_DISTANCE_PX) return true;
  if (top < previousTop - 1) return false;
  return following;
}

// "Jump to latest" is offered only when there is a message to jump to and the person left it.
export function showJump(away: boolean, empty: boolean): boolean {
  return away && !empty;
}
