const { execFile } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: options.timeout || 120000, windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        error.stderr = stderr;
        reject(error);
        return;
      }
      resolve(String(stdout || "").trim());
    });
  });
}

function firstSentences(text, count = 4) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .filter(Boolean)
    .slice(0, count)
    .join(" ");
}

function extractKeywords(text) {
  const stop = new Set("about after again against all also and are because been being but can could did does doing for from had has have her him his how into its job more most not our out own role she should than that the their them then there they this use was were what when where which who why will with you your".split(" "));
  const counts = new Map();
  for (const word of String(text || "").toLowerCase().match(/[a-z][a-z0-9+#.-]{2,}/g) || []) {
    if (!stop.has(word)) {
      counts.set(word, (counts.get(word) || 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([word]) => word);
}

function buildPrompt({ question, mode, resumeText, jobText, responseLength }) {
  const length = responseLength || "medium";
  const format = mode === "detailed"
    ? "Use exactly four labeled sections: Situation, Task, Action, Result. Keep each section interview-ready and specific."
    : "Use one concise spoken paragraph. Lead with the answer, give one supporting example, and close with impact.";
  return [
    "You are an interview response coach. Draft a recruiter-ready spoken answer.",
    `Mode: ${mode === "detailed" ? "Detailed STAR format" : "Quick 30-60 second answer"}.`,
    `Length: ${length}.`,
    format,
    `Resume context: ${firstSentences(resumeText, 8) || "Not provided."}`,
    `Job context: ${firstSentences(jobText, 8) || "Not provided."}`,
    `Question: ${question}`,
    "Answer:"
  ].join("\n");
}

async function generateWithLocalModel(prompt) {
  const bin = process.env.LLAMA_CPP_BIN || process.env.LLAMA_BIN || "llama-cli";
  const model = process.env.LLAMA_MODEL;
  if (!model) {
    throw new Error("LLAMA_MODEL is not configured.");
  }
  return runCommand(bin, ["-m", model, "-p", prompt, "-n", "280", "--temp", "0.35"], { timeout: 180000 });
}

function fallbackAnswer({ question, mode, resumeText, jobText }) {
  const resumeKeywords = extractKeywords(resumeText);
  const jobKeywords = extractKeywords(jobText);
  const useful = [...new Set([...resumeKeywords.slice(0, 4), ...jobKeywords.slice(0, 4)])];
  const focus = useful.length ? useful.join(", ") : "the role requirements and my relevant experience";
  if (mode === "detailed") {
    return [
      `Situation: In a recent role, I worked on a challenge closely connected to ${focus}. The context required both technical judgment and clear communication with the people affected by the decision.`,
      "Task: My responsibility was to clarify the goal, reduce ambiguity, and deliver an outcome that was useful beyond the immediate request.",
      "Action: I broke the problem into smaller decisions, validated the highest-risk assumptions first, kept stakeholders updated, and adjusted the solution based on feedback.",
      "Result: The result was a cleaner outcome, faster alignment, and a lesson I can apply here: make progress visible while keeping the work tied to business impact."
    ].join("\n");
  }
  return `I would connect this to ${focus}. A strong example is a situation where I had to clarify the goal, take practical action, and communicate the result clearly. The key point I would emphasize is that I do not just complete tasks; I try to make the outcome measurable, understandable, and useful for the team.`;
}

async function generateAnswer(input) {
  const prompt = buildPrompt(input);
  try {
    const answer = await generateWithLocalModel(prompt);
    return { answer: answer || fallbackAnswer(input), engine: "llama.cpp" };
  } catch (error) {
    return { answer: fallbackAnswer(input), engine: "local-fallback", warning: error.message };
  }
}

async function transcribeAudio(audioBuffer) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "ia-audio-"));
  const audioPath = path.join(tmpDir, "recording.webm");
  await fs.writeFile(audioPath, Buffer.from(audioBuffer));
  const whisperBin = process.env.WHISPER_BIN || "whisper";
  try {
    const stdout = await runCommand(whisperBin, [audioPath, "--model", "base", "--output_format", "txt", "--output_dir", tmpDir], { timeout: 180000 });
    const txtPath = path.join(tmpDir, "recording.txt");
    let transcript = stdout;
    try {
      transcript = await fs.readFile(txtPath, "utf8");
    } catch {
      // Some Whisper builds only write to stdout.
    }
    return { transcript: transcript.trim(), engine: "whisper" };
  } catch (error) {
    return {
      transcript: "Local Whisper was not available. Type or paste the interview question, then generate an answer.",
      engine: "manual-fallback",
      warning: error.message
    };
  }
}

async function ocrImage(imagePath) {
  const tesseractBin = process.env.TESSERACT_BIN || "tesseract";
  const outBase = imagePath.replace(/\.[^.]+$/, "");
  try {
    await runCommand(tesseractBin, [imagePath, outBase], { timeout: 120000 });
    const text = await fs.readFile(`${outBase}.txt`, "utf8");
    return { text: text.trim(), engine: "tesseract" };
  } catch (error) {
    return { text: "OCR engine not available. Review the captured screenshot manually or install Tesseract.", engine: "manual-fallback", warning: error.message };
  }
}

function generateNotes(resumeText, jobText) {
  const keywords = [...new Set([...extractKeywords(resumeText), ...extractKeywords(jobText)])].slice(0, 8);
  const sentences = String(resumeText || "").split(/\r?\n|(?<=[.!?])\s+/).filter((line) => line.trim().length > 30).slice(0, 4);
  return [
    ...keywords.slice(0, 5).map((keyword) => `Mention ${keyword} when relevant.`),
    ...sentences.map((sentence) => firstSentences(sentence, 1))
  ].slice(0, 8);
}

function practiceQuestion(resumeText, jobText) {
  const keywords = extractKeywords(`${jobText} ${resumeText}`);
  const topic = keywords[0] || "your most relevant experience";
  return `Tell me about a time you used ${topic} to solve a real problem.`;
}

function practiceFeedback(answer, jobText) {
  const keywords = extractKeywords(jobText).slice(0, 5);
  const wordCount = String(answer || "").trim().split(/\s+/).filter(Boolean).length;
  const hasImpact = /result|impact|improved|increased|reduced|saved|delivered|measured/i.test(answer);
  const hasStructure = /situation|task|action|result|first|then|finally/i.test(answer);
  const relevanceHits = keywords.filter((keyword) => String(answer || "").toLowerCase().includes(keyword.toLowerCase())).length;
  const clarity = Math.max(1, Math.min(5, wordCount > 40 && wordCount < 160 ? 4 : 3) + (hasStructure ? 1 : 0));
  const relevance = Math.max(1, Math.min(5, 2 + relevanceHits));
  const confidence = Math.max(1, Math.min(5, 3 + (hasImpact ? 1 : 0) + (/I\b|my\b|owned|led/i.test(answer) ? 1 : 0)));
  const notes = [];
  notes.push(wordCount > 140 ? "Consider tightening the answer for a live interview." : "Length is suitable for a spoken response.");
  notes.push(hasImpact ? "Good: you included impact language." : "Add a measurable result or business impact.");
  notes.push(hasStructure ? "The answer has a clear structure." : "Use a clearer setup, action, and result flow.");
  if (keywords.length) {
    notes.push(`Tie the answer back to role keywords: ${keywords.join(", ")}.`);
  }
  return { scores: { clarity, relevance, confidence }, notes };
}

function analytics(transcript) {
  const answers = transcript.filter((entry) => entry.answer).map((entry) => entry.answer);
  const averageWords = answers.length
    ? Math.round(answers.reduce((sum, answer) => sum + answer.split(/\s+/).filter(Boolean).length, 0) / answers.length)
    : 0;
  const suggestions = [];
  if (averageWords > 130) {
    suggestions.push("Shorten STAR answers so the result lands sooner.");
  }
  suggestions.push("Lead with the answer first, then support it with one example.");
  suggestions.push("Emphasize leadership, ownership, and quantified outcomes where possible.");
  return { answerCount: answers.length, averageWords, suggestions };
}

async function commandAvailable(command) {
  try {
    const probe = process.platform === "win32" ? "where" : "which";
    await runCommand(probe, [command], { timeout: 10000 });
    return true;
  } catch {
    return false;
  }
}

async function toolStatus() {
  const whisper = process.env.WHISPER_BIN || "whisper";
  const tesseract = process.env.TESSERACT_BIN || "tesseract";
  const llama = process.env.LLAMA_CPP_BIN || process.env.LLAMA_BIN || "llama-cli";
  return {
    whisper: { command: whisper, available: await commandAvailable(whisper) },
    tesseract: { command: tesseract, available: await commandAvailable(tesseract) },
    llama: { command: llama, available: Boolean(process.env.LLAMA_MODEL) && await commandAvailable(llama), model: process.env.LLAMA_MODEL || "" }
  };
}

module.exports = {
  generateAnswer,
  transcribeAudio,
  ocrImage,
  generateNotes,
  practiceQuestion,
  practiceFeedback,
  analytics,
  toolStatus
};
