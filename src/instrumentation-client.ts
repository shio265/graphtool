import { configureEditorPreview } from "./lib/editor-preview";

// This must finish before hydration: an asynchronous import can miss animations.
if (process.env.NODE_ENV === "development" && Reflect.get(window, "__ANIMEJS_EDITOR_WORKSPACE__") === true) {
  configureEditorPreview();
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Synchronous, dev-only initialization.
  require("@animatorkit/editor");
}
