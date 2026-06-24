const { contextBridge, ipcRenderer } = require("electron");

const listeners = new Set();

function onHotkey(channel, callback) {
  ipcRenderer.on(channel, callback);
  listeners.add([channel, callback]);
}

contextBridge.exposeInMainWorld("interviewAssistant", {
  setOpacity: (opacity) => ipcRenderer.invoke("window:set-opacity", opacity),
  setClickthrough: (enabled) => ipcRenderer.invoke("window:set-clickthrough", enabled),
  registerHotkeys: (hotkeys) => ipcRenderer.invoke("hotkeys:register", hotkeys),
  minimize: () => ipcRenderer.invoke("window:minimize"),
  close: () => ipcRenderer.invoke("window:close"),
  openDocument: () => ipcRenderer.invoke("dialog:open-document"),
  createSession: (payload) => ipcRenderer.invoke("session:create", payload),
  getSession: (id) => ipcRenderer.invoke("session:get", id),
  updateSession: (id, patch) => ipcRenderer.invoke("session:update", id, patch),
  deleteSession: (id) => ipcRenderer.invoke("session:delete", id),
  transcribeAudio: (sessionId, audioBuffer) => ipcRenderer.invoke("audio:transcribe", sessionId, audioBuffer),
  generateAnswer: (payload) => ipcRenderer.invoke("answer:generate", payload),
  captureScreenshot: (sessionId) => ipcRenderer.invoke("screenshot:capture", sessionId),
  answerScreenshot: (sessionId, text, mode, responseLength) => ipcRenderer.invoke("screenshot:answer", sessionId, text, mode, responseLength),
  practiceQuestion: (sessionId) => ipcRenderer.invoke("practice:question", sessionId),
  practiceFeedback: (sessionId, answer) => ipcRenderer.invoke("practice:feedback", sessionId, answer),
  analytics: (sessionId) => ipcRenderer.invoke("analytics:get", sessionId),
  toolStatus: () => ipcRenderer.invoke("tools:status"),
  exportTranscript: (sessionId) => ipcRenderer.invoke("transcript:export", sessionId),
  onRecordHotkey: (callback) => onHotkey("hotkey:record", callback),
  onScreenshotHotkey: (callback) => onHotkey("hotkey:screenshot", callback),
  onOpacityHotkey: (callback) => onHotkey("hotkey:opacity", callback),
  onClickthroughHotkey: (callback) => onHotkey("hotkey:clickthrough", callback),
  removeHotkeyListeners: () => {
    for (const [channel, callback] of listeners) {
      ipcRenderer.removeListener(channel, callback);
    }
    listeners.clear();
  }
});
