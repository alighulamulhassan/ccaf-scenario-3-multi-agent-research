// ============================================================================
// server.js — streams REAL agent execution to the frontend via SSE
// ============================================================================
// The frontend tree animates from these events. Nothing is on a timer —
// each node lights up when the actual agent starts/finishes.
// ============================================================================

import express from "express";
import cors    from "cors";
import { runResearch } from "./agents.js";

const app = express();
app.use(cors());
app.use(express.json());

// ── Colour helpers (shared log style with agents.js) ─────────────────────────
const C = {
  reset: "\x1b[0m", bold: "\x1b[1m", dim: "\x1b[2m",
  cyan: "\x1b[36m", gray: "\x1b[90m", green: "\x1b[32m", red: "\x1b[31m",
};

let requestCount = 0;

// ── GET /research?topic=...&mode=production|naive ────────────────────────────
// Server-Sent Events stream. Each emit(...) in agents.js becomes one SSE event
// that the frontend consumes to animate the live delegation tree.
app.get("/research", async (req, res) => {
  const topic = (req.query.topic || "").toString().trim();
  const mode  = req.query.mode === "naive" ? "naive" : "production";

  if (!topic) {
    res.status(400).json({ error: "Provide a ?topic= query parameter" });
    return;
  }

  const reqId = ++requestCount;
  const startMs = Date.now();
  console.log(`\n${C.cyan}${C.bold}[REQUEST #${reqId}]${C.reset} ${C.cyan}SSE stream opened${C.reset}`);
  console.log(`${C.gray}  topic: "${topic}"${C.reset}`);
  console.log(`${C.gray}  mode:  ${mode}${C.reset}`);

  res.setHeader("Content-Type",  "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection",    "keep-alive");
  res.flushHeaders();

  let eventCount = 0;

  const emit = (event) => {
    eventCount++;
    const payload = JSON.stringify(event);
    res.write(`data: ${payload}\n\n`);

    // Log each SSE event with a short summary
    const summary = sseEventSummary(event);
    if (summary) {
      console.log(`${C.gray}  → [evt ${eventCount}] ${event.type}${summary}${C.reset}`);
    }
  };

  try {
    await runResearch(topic, mode, emit);
  } catch (err) {
    emit({ type: "error", message: err.message });
  } finally {
    res.write("event: end\ndata: {}\n\n");
    res.end();
    const elapsed = ((Date.now() - startMs) / 1000).toFixed(1);
    console.log(`${C.cyan}[REQUEST #${reqId}]${C.reset} stream closed — ${eventCount} events in ${elapsed}s\n`);
  }
});

// Returns a short human-readable suffix for each SSE event type
function sseEventSummary(ev) {
  switch (ev.type) {
    case "run_start":    return ` — topic: "${ev.topic?.slice(0, 40)}", mode: ${ev.mode}`;
    case "agent_start":  return ` — ${ev.agent}${ev.subtopic ? ` (${ev.subtopic.slice(0, 30)})` : ev.step ? ` · ${ev.step}` : ""}`;
    case "agent_done":   return ` — ${ev.agent}${ev.subtopic ? ` (${ev.subtopic.slice(0, 30)})` : ev.step ? ` · ${ev.step}` : ""}${ev.duration ? ` [${ev.duration}ms]` : ""}`;
    case "decomposed":   return ` — ${ev.subtopics?.length} subtopics`;
    case "finding":      return ` — "${ev.subtopic?.slice(0, 30)}"`;
    case "analysed":     return ` — mode: ${ev.mode}`;
    case "report":       return ` — ${ev.report?.citations?.length ?? 0} citation(s)`;
    case "coverage":     return ` — ${ev.gaps?.length === 0 ? "no gaps" : `${ev.gaps?.length} gap(s)`}`;
    case "run_done":     return ` — mode: ${ev.mode}`;
    case "error":        return ` — ${ev.message}`;
    default:             return "";
  }
}

app.get("/health", (_req, res) => res.json({ ok: true }));

const PORT = process.env.PORT || 8787;
app.listen(PORT, () => {
  console.log(`\n  ${C.bold}Multi-agent research server${C.reset}  →  http://localhost:${PORT}`);
  console.log(`  ${C.gray}ANTHROPIC_API_KEY: ${process.env.ANTHROPIC_API_KEY ? "set ✓" : "NOT SET ✗"}${C.reset}`);
  console.log(`  ${C.gray}Model: claude-sonnet-4-6${C.reset}`);
  console.log(`  ${C.gray}Endpoints: GET /research?topic=...&mode=production|naive${C.reset}`);
  console.log(`  ${C.gray}           GET /health${C.reset}\n`);
});
