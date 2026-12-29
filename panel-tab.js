// Shared by the side panels: follows the active tab of the panel's window and
// handles the optional permission to read every site.

const ALL_SITES = { origins: ["<all_urls>"] };

// Calls onSwitch(tabId) now and whenever another tab comes to the front.
export async function followActiveTab(onSwitch) {
  const { id: windowId } = await chrome.windows.getCurrent();
  let switched = false;
  chrome.tabs.onActivated.addListener((info) => {
    if (info.windowId !== windowId) return;
    switched = true;
    onSwitch(info.tabId);
  });
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (tab && !switched) onSwitch(tab.id);
}

// Without this permission Chrome only lets the extension read a tab after its
// icon was clicked there. The #access box offers it until it's granted.
export function offerAccess(onGranted) {
  const box = document.getElementById("access");
  const update = async () => {
    box.hidden = await chrome.permissions.contains(ALL_SITES);
  };
  box.querySelector("button").addEventListener("click", () => chrome.permissions.request(ALL_SITES).catch(() => {}));
  chrome.permissions.onAdded.addListener(async () => {
    await update();
    if (box.hidden) onGranted();
  });
  chrome.permissions.onRemoved.addListener(update);
  update();
}

export async function unreadableMessage() {
  return (await chrome.permissions.contains(ALL_SITES))
    ? "Chrome doesn't let extensions read this page. Open a normal website and it will be checked automatically."
    : "This tab can't be read yet. Allow access to all websites, or click the extension icon on this tab and open the tool again.";
}
