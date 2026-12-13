/**
 * UI -> controller commands that need chart geometry (so Redux alone can't do them).
 * Buttons call `sendDrawingCommand`; the controller listens on `document`.
 */
export type DrawingCommand = "finish" | "cancel" | "duplicate" | "paste";

const EVENT = "backtrace:drawing-command";

export const sendDrawingCommand = (command: DrawingCommand) =>
  document.dispatchEvent(new CustomEvent<DrawingCommand>(EVENT, { detail: command }));

export const onDrawingCommand = (handler: (c: DrawingCommand) => void) => {
  const listener = (e: Event) => handler((e as CustomEvent<DrawingCommand>).detail);
  document.addEventListener(EVENT, listener);
  return () => document.removeEventListener(EVENT, listener);
};
