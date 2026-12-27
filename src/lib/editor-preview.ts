export function configureEditorPreview() {
  const frame = window.frameElement as HTMLIFrameElement | null;
  if (!frame?.matches("iframe[data-tweaks-docked]")) return;
  // Enlarge the iframe's layout viewport before scaling it, so 80% preview
  // still fills the dock. Keep editor panels and the standalone app at 100%.
  frame.style.width = "125%";
  frame.style.height = "125%";
  frame.style.transform = "scale(0.8)";
  frame.style.transformOrigin = "top left";
  if (frame.parentElement) frame.parentElement.style.overflow = "hidden";
}
