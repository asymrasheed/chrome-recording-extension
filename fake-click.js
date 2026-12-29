// Fake Data: Alt+double-click (Cmd on a Mac) fills one field, with Shift the
// whole form. Added to pages only when the user turns this on in the panel.
// Real double-clicks only, so a page can't start it by itself.
if (!window.__fakeClickReady) {
  window.__fakeClickReady = true;
  document.addEventListener(
    "dblclick",
    (e) => {
      if (!e.isTrusted || !(e.altKey || (e.metaKey && navigator.platform.startsWith("Mac")))) return;
      window.__fakeClicked = e.composedPath()[0];
      try {
        chrome.runtime.sendMessage({ type: "fake-fill", form: e.shiftKey }).catch(() => {});
      } catch (err) {
        // the extension was updated or removed since this page loaded
      }
    },
    true
  );
}
