const { app, BrowserWindow, desktopCapturer, dialog, globalShortcut, ipcMain, screen, shell } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const { EncryptedStore } = require("./storage");
const ai = require("./local-ai");

let mainWindow;
let store;
let activeHotkeys = {
  "CommandOrControl+Shift+R": "hotkey:record",
  "CommandOrControl+Shift+S": "hotkey:screenshot",
  "CommandOrControl+Shift+T": "hotkey:opacity",
  "CommandOrControl+Shift+X": "hotkey:clickthrough"
};

function createWindow() {
  const display = screen.getPrimaryDisplay();
  const { width, height } = display.workAreaSize;

  mainWindow = new BrowserWindow({
    width: Math.min(920, width - 80),
    height: Math.min(720, height - 80),
    minWidth: 420,
    minHeight: 420,
    transparent: true,
    frame: false,
    resizable: true,
    alwaysOnTop: true,
    skipTaskbar: false,
    hasShadow: false,
    backgroundColor: "#00000000",
    title: "Interview Assistant",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.setAlwaysOnTop(true, "screen-saver");
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.setContentProtection(true);
  mainWindow.setOpacity(0.92);
  mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));
}

function registerHotkeys(hotkeys = activeHotkeys) {
  globalShortcut.unregisterAll();
  activeHotkeys = hotkeys;
  const results = {};
  for (const [accelerator, channel] of Object.entries(activeHotkeys)) {
    if (!accelerator.trim()) {
      results[accelerator] = false;
      continue;
    }
    results[accelerator] = globalShortcut.register(accelerator, () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(channel);
      }
    });
  }
  return results;
}

async function readUpload(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".txt" || ext === ".md" || ext === ".csv") {
    return fs.readFile(filePath, "utf8");
  }
  if (ext === ".pdf") {
    const outPath = path.join(app.getPath("temp"), `ia-pdf-${Date.now()}.txt`);
    const { execFile } = require("node:child_process");
    try {
      await new Promise((resolve, reject) => {
        execFile("pdftotext", [filePath, outPath], { windowsHide: true, timeout: 60000 }, (error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      });
      return fs.readFile(outPath, "utf8");
    } catch {
      return "PDF upload saved. Install Poppler pdftotext or upload a text export to parse full PDF content locally.";
    }
  }
  return fs.readFile(filePath, "utf8");
}

function getSessionOrThrow(id) {
  const session = store.getSession(id);
  if (!session) {
    throw new Error("Session not found.");
  }
  return session;
}

async function captureScreenshot(sessionId) {
  if (!mainWindow) {
    throw new Error("Window unavailable.");
  }

  mainWindow.hide();
  await new Promise((resolve) => setTimeout(resolve, 250));

  try {
    const sources = await desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: screen.getPrimaryDisplay().size
    });
    const source = sources[0];
    if (!source) {
      throw new Error("No screen source found.");
    }
    const dir = path.join(app.getPath("userData"), "captures");
    await fs.mkdir(dir, { recursive: true });
    const imagePath = path.join(dir, `${Date.now()}.png`);
    await fs.writeFile(imagePath, source.thumbnail.toPNG());
    const ocr = await ai.ocrImage(imagePath);
    const entry = store.appendScreenshot(sessionId, { imagePath, text: ocr.text, engine: ocr.engine });
    return { ...entry, warning: ocr.warning };
  } finally {
    mainWindow.showInactive();
  }
}

app.whenReady().then(() => {
  store = new EncryptedStore(app.getPath("userData"));
  createWindow();
  registerHotkeys();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

ipcMain.handle("window:set-opacity", (_event, opacity) => {
  mainWindow.setOpacity(Math.max(0.18, Math.min(1, Number(opacity) || 0.9)));
});

ipcMain.handle("window:set-clickthrough", (_event, enabled) => {
  mainWindow.setIgnoreMouseEvents(Boolean(enabled), { forward: true });
});

ipcMain.handle("hotkeys:register", (_event, hotkeys) => registerHotkeys(hotkeys));

ipcMain.handle("window:minimize", () => mainWindow.minimize());
ipcMain.handle("window:close", () => mainWindow.close());

ipcMain.handle("dialog:open-document", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openFile"],
    filters: [
      { name: "Documents", extensions: ["pdf", "txt", "md"] },
      { name: "All Files", extensions: ["*"] }
    ]
  });
  if (result.canceled || !result.filePaths[0]) {
    return null;
  }
  const filePath = result.filePaths[0];
  const text = await readUpload(filePath);
  return { filePath, name: path.basename(filePath), text };
});

ipcMain.handle("session:create", (_event, payload) => {
  const notes = ai.generateNotes(payload.resumeText, payload.jobText);
  return store.createSession({ ...payload, notes });
});

ipcMain.handle("session:get", (_event, id) => getSessionOrThrow(id));

ipcMain.handle("session:update", (_event, id, patch) => store.updateSession(id, patch));

ipcMain.handle("session:delete", (_event, id) => store.deleteSession(id));

ipcMain.handle("audio:transcribe", async (_event, sessionId, audioArrayBuffer) => {
  getSessionOrThrow(sessionId);
  const result = await ai.transcribeAudio(Buffer.from(audioArrayBuffer));
  return result;
});

ipcMain.handle("answer:generate", async (_event, payload) => {
  const session = getSessionOrThrow(payload.sessionId);
  const result = await ai.generateAnswer({
    question: payload.question,
    mode: payload.mode,
    responseLength: payload.responseLength,
    resumeText: session.resumeText,
    jobText: session.jobText
  });
  const entry = store.appendTranscript(session.id, {
    question: payload.question,
    answer: result.answer,
    mode: payload.mode,
    engine: result.engine
  });
  return { ...entry, warning: result.warning };
});

ipcMain.handle("screenshot:capture", async (_event, sessionId) => captureScreenshot(sessionId));

ipcMain.handle("screenshot:answer", async (_event, sessionId, screenshotText, mode, responseLength) => {
  const session = getSessionOrThrow(sessionId);
  const question = `Interpret this interview screenshot or coding prompt and suggest a response:\n${screenshotText}`;
  const result = await ai.generateAnswer({
    question,
    mode,
    responseLength,
    resumeText: session.resumeText,
    jobText: session.jobText
  });
  const entry = store.appendTranscript(session.id, {
    question,
    answer: result.answer,
    mode,
    engine: result.engine,
    source: "screenshot"
  });
  return { ...entry, warning: result.warning };
});

ipcMain.handle("practice:question", (_event, sessionId) => {
  const session = getSessionOrThrow(sessionId);
  return ai.practiceQuestion(session.resumeText, session.jobText);
});

ipcMain.handle("practice:feedback", (_event, sessionId, answer) => {
  const session = getSessionOrThrow(sessionId);
  return ai.practiceFeedback(answer, session.jobText);
});

ipcMain.handle("analytics:get", (_event, sessionId) => {
  const session = getSessionOrThrow(sessionId);
  return ai.analytics(session.transcript);
});

ipcMain.handle("tools:status", () => ai.toolStatus());

ipcMain.handle("transcript:export", async (_event, sessionId) => {
  const session = getSessionOrThrow(sessionId);
  const result = await dialog.showSaveDialog(mainWindow, {
    title: "Export interview transcript",
    defaultPath: `interview-transcript-${new Date().toISOString().slice(0, 10)}.txt`,
    filters: [{ name: "Text", extensions: ["txt"] }]
  });
  if (result.canceled || !result.filePath) {
    return null;
  }
  const lines = [
    "Interview Assistant Transcript",
    `Created: ${session.createdAt}`,
    "",
    ...session.transcript.flatMap((entry, index) => [
      `Q${index + 1}: ${entry.question}`,
      `A${index + 1}: ${entry.answer}`,
      `Mode: ${entry.mode} | Engine: ${entry.engine}`,
      ""
    ])
  ];
  await fs.writeFile(result.filePath, lines.join("\n"), "utf8");
  shell.showItemInFolder(result.filePath);
  return result.filePath;
});
