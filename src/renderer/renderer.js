const api = window.interviewAssistant;

const state = {
  resumeText: "",
  jobText: "",
  session: null,
  mode: "quick",
  responseLength: "medium",
  recorder: null,
  chunks: [],
  recording: false,
  clickthrough: false,
  hiddenOpacity: false
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const els = {
  setupPanel: $("#setupPanel"),
  workspacePanel: $("#workspacePanel"),
  resumeName: $("#resumeName"),
  jobName: $("#jobName"),
  resumeButton: $("#resumeButton"),
  jobButton: $("#jobButton"),
  startSessionButton: $("#startSessionButton"),
  autoDeleteInput: $("#autoDeleteInput"),
  opacityInput: $("#opacityInput"),
  lengthInput: $("#lengthInput"),
  statusDot: $("#statusDot"),
  engineStatus: $("#engineStatus"),
  questionInput: $("#questionInput"),
  recordButton: $("#recordButton"),
  answerButton: $("#answerButton"),
  speakButton: $("#speakButton"),
  answerOutput: $("#answerOutput"),
  notesList: $("#notesList"),
  screenshotButton: $("#screenshotButton"),
  screenshotText: $("#screenshotText"),
  screenshotAnswerButton: $("#screenshotAnswerButton"),
  practiceQuestionButton: $("#practiceQuestionButton"),
  practiceQuestion: $("#practiceQuestion"),
  practiceAnswer: $("#practiceAnswer"),
  practiceFeedbackButton: $("#practiceFeedbackButton"),
  practiceFeedback: $("#practiceFeedback"),
  analyticsOutput: $("#analyticsOutput"),
  refreshAnalyticsButton: $("#refreshAnalyticsButton"),
  exportButton: $("#exportButton"),
  deleteSessionButton: $("#deleteSessionButton"),
  recordHotkey: $("#recordHotkey"),
  screenshotHotkey: $("#screenshotHotkey"),
  opacityHotkey: $("#opacityHotkey"),
  pointerHotkey: $("#pointerHotkey"),
  saveHotkeysButton: $("#saveHotkeysButton"),
  toolStatus: $("#toolStatus"),
  refreshToolsButton: $("#refreshToolsButton"),
  minimizeButton: $("#minimizeButton"),
  closeButton: $("#closeButton"),
  clickthroughButton: $("#clickthroughButton")
};

function setStatus(message, ready = false) {
  els.engineStatus.textContent = message;
  els.statusDot.classList.toggle("ready", ready);
  if (ready) {
    setTimeout(() => els.statusDot.classList.remove("ready"), 2400);
  }
}

function ensureSession() {
  if (!state.session) {
    throw new Error("Start a session first.");
  }
  return state.session;
}

function renderNotes(notes) {
  els.notesList.innerHTML = "";
  for (const note of notes.length ? notes : ["Upload a resume or job description to build tailored reminders."]) {
    const item = document.createElement("li");
    item.textContent = note;
    els.notesList.appendChild(item);
  }
}

async function upload(kind) {
  const doc = await api.openDocument();
  if (!doc) {
    return;
  }
  if (kind === "resume") {
    state.resumeText = doc.text;
    els.resumeName.textContent = doc.name;
  } else {
    state.jobText = doc.text;
    els.jobName.textContent = doc.name;
  }
}

async function startSession() {
  state.session = await api.createSession({
    resumeText: state.resumeText,
    jobText: state.jobText,
    autoDelete: els.autoDeleteInput.checked
  });
  els.setupPanel.classList.add("hidden");
  els.workspacePanel.classList.remove("hidden");
  renderNotes(state.session.notes || []);
  await refreshTools();
  setStatus("Session ready. Local tools are used when available.", true);
}

async function startRecording() {
  ensureSession();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  state.chunks = [];
  state.recorder = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : undefined });
  state.recorder.ondataavailable = (event) => {
    if (event.data.size > 0) {
      state.chunks.push(event.data);
    }
  };
  state.recorder.onstop = async () => {
    stream.getTracks().forEach((track) => track.stop());
    setStatus("Transcribing with local Whisper if available...");
    const blob = new Blob(state.chunks, { type: "audio/webm" });
    const buffer = await blob.arrayBuffer();
    const result = await api.transcribeAudio(state.session.id, buffer);
    els.questionInput.value = result.transcript;
    setStatus(`${result.engine}: transcript ready`, true);
    if (result.engine !== "manual-fallback") {
      await generateAnswer();
    }
    if (result.warning) {
      console.warn(result.warning);
    }
  };
  state.recorder.start();
  state.recording = true;
  els.recordButton.textContent = "Stop Recording";
  setStatus("Recording interviewer audio...");
}

function stopRecording() {
  if (state.recorder && state.recording) {
    state.recorder.stop();
  }
  state.recording = false;
  els.recordButton.textContent = "Start Recording";
}

async function toggleRecording() {
  if (state.recording) {
    stopRecording();
  } else {
    await startRecording();
  }
}

async function generateAnswer() {
  const session = ensureSession();
  const question = els.questionInput.value.trim();
  if (!question) {
    setStatus("Paste or record a question first.");
    return;
  }
  setStatus("Drafting answer locally...");
  const entry = await api.generateAnswer({
    sessionId: session.id,
    question,
    mode: state.mode,
    responseLength: state.responseLength
  });
  els.answerOutput.textContent = entry.answer;
  setStatus(`${entry.engine}: answer ready`, true);
}

async function captureScreenshot() {
  const session = ensureSession();
  setStatus("Capturing screen and running OCR...");
  const entry = await api.captureScreenshot(session.id);
  els.screenshotText.value = entry.text;
  setStatus(`${entry.engine}: screenshot processed`, true);
}

async function answerScreenshot() {
  const session = ensureSession();
  const text = els.screenshotText.value.trim();
  if (!text) {
    setStatus("Capture a screenshot or paste OCR text first.");
    return;
  }
  setStatus("Interpreting screenshot prompt...");
  const entry = await api.answerScreenshot(session.id, text, state.mode, state.responseLength);
  els.answerOutput.textContent = entry.answer;
  setStatus(`${entry.engine}: screenshot response ready`, true);
}

async function practiceQuestion() {
  const session = ensureSession();
  els.practiceQuestion.textContent = await api.practiceQuestion(session.id);
}

async function practiceFeedback() {
  const session = ensureSession();
  const feedback = await api.practiceFeedback(session.id, els.practiceAnswer.value);
  els.practiceFeedback.innerHTML = "";
  const scoreItem = document.createElement("li");
  scoreItem.textContent = `Scores - clarity ${feedback.scores.clarity}/5, relevance ${feedback.scores.relevance}/5, confidence ${feedback.scores.confidence}/5`;
  els.practiceFeedback.appendChild(scoreItem);
  for (const note of feedback.notes) {
    const item = document.createElement("li");
    item.textContent = note;
    els.practiceFeedback.appendChild(item);
  }
}

async function refreshAnalytics() {
  const session = ensureSession();
  const result = await api.analytics(session.id);
  els.analyticsOutput.innerHTML = `
    <p><strong>${result.answerCount}</strong> generated answers</p>
    <p><strong>${result.averageWords}</strong> average words per answer</p>
    <ul>${result.suggestions.map((item) => `<li>${item}</li>`).join("")}</ul>
  `;
}

function speakAnswer() {
  const text = els.answerOutput.textContent.trim();
  if (!text || !("speechSynthesis" in window)) {
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = 0.98;
  utterance.pitch = 1;
  window.speechSynthesis.speak(utterance);
}

function setLength(value) {
  state.responseLength = { 1: "short", 2: "medium", 3: "long" }[value] || "medium";
}

async function toggleOpacity() {
  state.hiddenOpacity = !state.hiddenOpacity;
  const opacity = state.hiddenOpacity ? 0.18 : Number(els.opacityInput.value) / 100;
  await api.setOpacity(opacity);
}

async function toggleClickthrough() {
  state.clickthrough = !state.clickthrough;
  await api.setClickthrough(state.clickthrough);
  els.clickthroughButton.classList.toggle("active", state.clickthrough);
}

async function deleteSession() {
  const session = ensureSession();
  await api.deleteSession(session.id);
  state.session = null;
  els.workspacePanel.classList.add("hidden");
  els.setupPanel.classList.remove("hidden");
  setStatus("Session deleted.");
}

async function saveHotkeys() {
  const hotkeys = {
    record: els.recordHotkey.value,
    screenshot: els.screenshotHotkey.value,
    opacity: els.opacityHotkey.value,
    pointer: els.pointerHotkey.value
  };
  const result = await api.registerHotkeys({
    [hotkeys.record]: "hotkey:record",
    [hotkeys.screenshot]: "hotkey:screenshot",
    [hotkeys.opacity]: "hotkey:opacity",
    [hotkeys.pointer]: "hotkey:clickthrough"
  });
  const failed = Object.entries(result).filter(([, ok]) => !ok).map(([accelerator]) => accelerator);
  if (!failed.length) {
    localStorage.setItem("interview-assistant-hotkeys", JSON.stringify(hotkeys));
  }
  setStatus(failed.length ? `Could not register: ${failed.join(", ")}` : "Hotkeys updated.", failed.length === 0);
}

async function refreshTools() {
  const status = await api.toolStatus();
  els.toolStatus.innerHTML = "";
  for (const [name, details] of Object.entries(status)) {
    const item = document.createElement("div");
    item.className = `tool-pill ${details.available ? "available" : ""}`;
    item.innerHTML = `<strong>${name}</strong><span>${details.available ? "Available" : "Missing"}</span><small>${details.command}${details.model ? ` | ${details.model}` : ""}</small>`;
    els.toolStatus.appendChild(item);
  }
}

function loadHotkeys() {
  const raw = localStorage.getItem("interview-assistant-hotkeys");
  if (!raw) {
    return;
  }
  try {
    const hotkeys = JSON.parse(raw);
    els.recordHotkey.value = hotkeys.record || els.recordHotkey.value;
    els.screenshotHotkey.value = hotkeys.screenshot || els.screenshotHotkey.value;
    els.opacityHotkey.value = hotkeys.opacity || els.opacityHotkey.value;
    els.pointerHotkey.value = hotkeys.pointer || els.pointerHotkey.value;
    saveHotkeys();
  } catch {
    localStorage.removeItem("interview-assistant-hotkeys");
  }
}

els.resumeButton.addEventListener("click", () => upload("resume"));
els.jobButton.addEventListener("click", () => upload("job"));
els.startSessionButton.addEventListener("click", startSession);
els.opacityInput.addEventListener("input", (event) => api.setOpacity(Number(event.target.value) / 100));
els.lengthInput.addEventListener("input", (event) => setLength(event.target.value));
els.recordButton.addEventListener("click", toggleRecording);
els.answerButton.addEventListener("click", generateAnswer);
els.speakButton.addEventListener("click", speakAnswer);
els.screenshotButton.addEventListener("click", captureScreenshot);
els.screenshotAnswerButton.addEventListener("click", answerScreenshot);
els.practiceQuestionButton.addEventListener("click", practiceQuestion);
els.practiceFeedbackButton.addEventListener("click", practiceFeedback);
els.refreshAnalyticsButton.addEventListener("click", refreshAnalytics);
els.exportButton.addEventListener("click", async () => api.exportTranscript(ensureSession().id));
els.deleteSessionButton.addEventListener("click", deleteSession);
els.saveHotkeysButton.addEventListener("click", saveHotkeys);
els.refreshToolsButton.addEventListener("click", refreshTools);
els.minimizeButton.addEventListener("click", api.minimize);
els.closeButton.addEventListener("click", async () => {
  if (state.session && state.session.autoDelete) {
    await api.deleteSession(state.session.id);
  }
  api.close();
});
els.clickthroughButton.addEventListener("click", toggleClickthrough);

for (const button of $$(".segmented button")) {
  button.addEventListener("click", () => {
    $$(".segmented button").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    state.mode = button.dataset.mode;
  });
}

api.onRecordHotkey(toggleRecording);
api.onScreenshotHotkey(captureScreenshot);
api.onOpacityHotkey(toggleOpacity);
api.onClickthroughHotkey(toggleClickthrough);

setLength(els.lengthInput.value);
loadHotkeys();
refreshTools();
