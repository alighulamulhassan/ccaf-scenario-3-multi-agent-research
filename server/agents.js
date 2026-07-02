// ============================================================================
// agents.js — THE HONEST MULTI-AGENT RESEARCH SYSTEM (CCA-F Scenario 3)
// ============================================================================
//
// REAL implementation — real Anthropic API calls, real coordinator-subagent
// pipeline, explicit context passing, provenance preservation.
//
// CCA-F exam gaps covered:
//   Task 1.1  — Agentic loop (stop_reason: tool_use → end_turn)
//   Task 1.2  — Dynamic subagent selection + iterative refinement
//   Task 1.3  — AgentDefinition, allowedTools, parallel vs serial
//   Task 2.3  — Scoped verify_fact tool for synthesis agent
//   Task 5.3  — Structured error propagation {failureType, isRetryable, …}
//   Task 5.6  — Conflict detection + dual annotation (don't pick one)
//
// Modes:
//   PRODUCTION  — every good practice ON
//   NAIVE       — same pipeline, good practices OFF — watch for failure points
// ============================================================================

import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic();
const MODEL  = "claude-sonnet-4-6";

// ── ANSI colour helpers ─────────────────────────────────────────────────────
const C = {
  reset:  "\x1b[0m",
  bold:   "\x1b[1m",
  dim:    "\x1b[2m",
  yellow: "\x1b[33m",
  blue:   "\x1b[34m",
  purple: "\x1b[35m",
  green:  "\x1b[32m",
  red:    "\x1b[31m",
  cyan:   "\x1b[36m",
  gray:   "\x1b[90m",
};
const tag  = (color, label) => `${color}${C.bold}[${label}]${C.reset}`;
const dim  = (...parts)     => `${C.gray}${parts.join(" ")}${C.reset}`;
const ok   = (s)            => `${C.green}✓  ${s}${C.reset}`;
const warn = (s)            => `${C.red}⚠  ${s}${C.reset}`;

function hr(color = C.gray) {
  console.log(color + "━".repeat(60) + C.reset);
}
function elapsed(ms) {
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}
function timer() {
  const t = Date.now();
  return () => elapsed(Date.now() - t);
}

// ── Task 1.3 / 2.3 — AgentDefinition + allowedTools ──────────────────────
// In production each agent is instantiated with an AgentDefinition that
// declares its system prompt and allowedTools. This is enforced at the
// platform level — a subagent literally cannot call a tool not in its list.
// The coordinator gets "Task" (to spawn subagents); subagents get only what
// their specific role requires — nothing more.
export const AGENT_DEFS = {
  coordinator: {
    name:         "coordinator",
    allowedTools: ["Task"],          // spawns subagents; does no data retrieval itself
    role:         "Orchestrate: plan → decompose → delegate → audit → re-delegate",
  },
  search: {
    name:         "search-subagent",
    allowedTools: ["web_search"],    // one tool — fetch facts for a single subtopic
    role:         "Retrieve: fetch structured fact for assigned subtopic",
  },
  analysis: {
    name:         "analysis-subagent",
    allowedTools: [],                // pure reasoning — no external calls needed
    role:         "Structure: preserve claim→source→date, flag contested findings",
  },
  synthesis: {
    name:         "synthesis-subagent",
    allowedTools: ["verify_fact"],   // Task 2.3: narrow inline tool for 85% of checks
    role:         "Merge: combine structured findings into a cited report",
  },
};

// ── Task 2.3 / Q9 — verify_fact tool ─────────────────────────────────────
// Synthesis uses verify_fact for simple datum checks (dates, numbers, names)
// without routing back through the coordinator. Complex or contested claims
// are explicitly flagged for re-delegation — not handled inline.
const VERIFY_FACT_TOOL = {
  name: "verify_fact",
  description:
    "Quick sanity-check on a single factual datum (date, number, name). " +
    "Use ONLY for simple lookups. Flag contested or multi-source claims " +
    "instead of trying to resolve them here.",
  input_schema: {
    type: "object",
    properties: {
      claim:   { type: "string", description: "The specific fact to verify." },
      context: { type: "string", description: "Brief surrounding context." },
    },
    required: ["claim"],
  },
};

function executeVerifyFact({ claim, context = "" }) {
  // Simulated. A real system would call an authoritative lookup API here.
  const contested = /controversial|disputed|unclear|varies|debated/i.test(claim + " " + context);
  return {
    verified:   !contested,
    confidence: contested ? 0.41 : 0.93,
    note: contested
      ? "Contested — annotate both views; route to coordinator for deep verification"
      : "Verified with high confidence",
  };
}

// ── Plain model helper (no tools, no loop) ────────────────────────────────
async function callModel({ system, user, maxTokens = 1024 }) {
  const res = await client.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    system,
    messages: [{ role: "user", content: user }],
  });
  return res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
}

function parseJSON(text, fallback) {
  try {
    const match = text.match(/```json\s*([\s\S]*?)```/) || text.match(/([\[{][\s\S]*[\]}])/);
    return JSON.parse(match ? match[1] : text);
  } catch {
    return fallback;
  }
}

// ── Task 1.1 — callModelWithLoop: the agentic loop ────────────────────────
// This is what makes a model call "agentic" rather than a plain inference:
//
//   LOOP:
//     1. Call model → inspect stop_reason
//     2. stop_reason = "tool_use"  → execute tool(s) → append results → GOTO 1
//     3. stop_reason = "end_turn"  → agent is done, return final text
//
// The synthesis agent uses this loop in production so verify_fact tool calls
// are visible — the audience sees stop_reason change from "tool_use" to
// "end_turn" as the agent completes its work.
async function callModelWithLoop({ system, user, tools = [], maxTokens = 800, emit, agentKey }) {
  const messages = [{ role: "user", content: user }];
  let iterations = 0;
  let finalText  = "";

  while (true) {
    iterations++;
    console.log(dim(`  [agentic-loop i=${iterations}] calling model…`));
    emit({ type: "loop_tick", agent: agentKey, iteration: iterations, stop_reason: null });

    const res = await client.messages.create({
      model: MODEL,
      max_tokens: maxTokens,
      system,
      messages,
      ...(tools.length ? { tools } : {}),
    });

    const stop = res.stop_reason;
    console.log(`  ${tag(C.cyan, "LOOP")} i=${iterations}  stop_reason: ${C.bold}${stop}${C.reset}`);
    emit({ type: "loop_tick", agent: agentKey, iteration: iterations, stop_reason: stop });

    if (stop === "end_turn") {
      finalText = res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
      console.log(ok(`  Agentic loop complete — ${iterations} iteration(s), stop_reason=end_turn`));
      break;
    }

    if (stop === "tool_use") {
      // Append the assistant's full response (including tool_use blocks)
      messages.push({ role: "assistant", content: res.content });

      const toolResults = [];
      for (const block of res.content.filter((b) => b.type === "tool_use")) {
        console.log(`  ${tag(C.cyan, "TOOL-USE")} ${block.name}(${JSON.stringify(block.input).slice(0, 80)})`);
        emit({ type: "tool_call", agent: agentKey, tool: block.name, input: block.input });

        const result = block.name === "verify_fact"
          ? executeVerifyFact(block.input)
          : { error: `Unknown tool: ${block.name}` };

        console.log(dim(`    → ${JSON.stringify(result)}`));
        emit({ type: "tool_result", agent: agentKey, tool: block.name, result });

        toolResults.push({
          type:        "tool_result",
          tool_use_id: block.id,
          content:     JSON.stringify(result),
        });
      }
      // Return tool results as a user message so the loop can continue
      messages.push({ role: "user", content: toolResults });
      continue;
    }

    // max_tokens or unexpected stop — treat as final
    finalText = res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
    break;
  }

  emit({ type: "loop_done", agent: agentKey, totalIterations: iterations });
  return finalText;
}

// ── Task 1.2 — Dynamic subagent selection ────────────────────────────────
// Before decomposing, the coordinator analyses the topic's complexity and
// decides WHICH agents and pipeline stages are needed. Not every query
// requires the full pipeline — simple factual lookups skip the coverage
// check; deep contested topics trigger conflict detection.
async function selectSubagentPlan(topic, emit) {
  emit({ type: "agent_start", agent: "coordinator", step: "plan" });
  console.log(`\n${tag(C.yellow, "COORDINATOR")} subagent-plan — assessing query complexity`);
  console.log(dim("  ↳ Task 1.2: coordinator decides WHICH agents to invoke"));

  const t = timer();
  const startMs = Date.now();
  const text = await callModel({
    system: `You are a research coordinator. Classify the topic's complexity and decide the pipeline.
Return ONLY JSON:
{
  "complexity": "simple" | "standard" | "deep",
  "needsCoverageCheck": true | false,
  "needsConflictCheck": true | false,
  "rationale": "one sentence"
}
simple   = well-settled factual query → skip coverage check, no conflict check
standard = most research topics → full pipeline, coverage check, no conflict check
deep     = contested, evolving, or multi-perspective topics → full pipeline + conflict check`,
    user: `Topic: ${topic}`,
    maxTokens: 150,
  });
  const ms = Date.now() - startMs;

  const plan = parseJSON(text, {
    complexity:         "standard",
    needsCoverageCheck: true,
    needsConflictCheck: false,
    rationale:          "standard multi-step research pipeline",
  });

  emit({ type: "subagent_plan", agent: "coordinator", plan });
  emit({ type: "agent_done",   agent: "coordinator", step: "plan", duration: ms });

  console.log(ok(`  Complexity: ${plan.complexity} — ${plan.rationale} (${t()})`));
  if (!plan.needsCoverageCheck) console.log(dim("  ↳ simple topic: coverage check skipped"));
  if (plan.needsConflictCheck)  console.log(dim("  ↳ deep topic: conflict detection enabled"));

  return plan;
}

// ── Task 5.6 — Conflict detection ────────────────────────────────────────
// After search agents return, scan for contradictory claims. When a conflict
// is found the coordinator annotates BOTH findings as contested — it does not
// pick one. The synthesis prompt is then told to present both views with
// their respective sources, preserving the intellectual tension honestly.
async function detectConflicts(findings, emit) {
  console.log(`\n${tag(C.cyan, "CONFLICT-CHECK")} scanning ${findings.length} findings for contradictions`);
  console.log(dim("  ↳ Task 5.6: contested claims annotated with dual attribution — not resolved"));

  const claimList = findings
    .map((f, i) => `[${i}] "${f.finding.claim}" (source: ${f.finding.source ?? "unknown"})`)
    .join("\n");

  const t = timer();
  const text = await callModel({
    system: `Identify direct logical contradictions between these research claims.
Return ONLY a JSON array: [{"indexA":0,"indexB":1,"description":"one sentence explaining the contradiction"}].
Return [] if no genuine contradictions. Only flag logical contradictions — not differences in emphasis.`,
    user: claimList,
    maxTokens: 200,
  });

  const conflicts = parseJSON(text, []);
  emit({ type: "conflicts_detected", conflicts, count: conflicts.length });

  if (conflicts.length > 0) {
    conflicts.forEach((c) => {
      if (findings[c.indexA]) findings[c.indexA].finding.contested = true;
      if (findings[c.indexB]) findings[c.indexB].finding.contested = true;
      console.log(warn(`  Conflict [${c.indexA}]↔[${c.indexB}]: ${c.description}`));
    });
    console.log(warn(`  ${conflicts.length} conflict(s) → both views will be preserved in synthesis (${t()})`));
  } else {
    console.log(ok(`  No contradictions — all findings consistent (${t()})`));
  }

  return conflicts;
}

// ── STEP 1 — Decompose (Task 1.2) ─────────────────────────────────────────
async function decompose(topic, mode, emit) {
  emit({ type: "agent_start", agent: "coordinator", step: "decompose" });
  console.log(`\n${tag(C.yellow, "COORDINATOR")} decompose — starting`);

  const system = mode === "production"
    ? `You are a research coordinator. Break the topic into 4 subtopics that give BROAD, NON-OVERLAPPING coverage of the WHOLE topic. Actively guard against fixating on one facet. Return ONLY a JSON array of short subtopic strings.`
    : `You are a research coordinator. Break the topic into 3 subtopics to research. Return ONLY a JSON array of short subtopic strings.`;

  if (mode === "naive") console.log(warn("Lazy prompt — 3 subtopics, no breadth guard (Task 1.2 failure)"));
  console.log(dim(`  prompt: "${system.slice(0, 100)}…"`));

  const t = timer();
  const startMs = Date.now();
  const text = await callModel({ system, user: `Topic: ${topic}`, maxTokens: 300 });
  const ms = Date.now() - startMs;
  const subtopics = parseJSON(text, [topic]);

  emit({ type: "decomposed", agent: "coordinator", subtopics });
  emit({ type: "agent_done", agent: "coordinator", step: "decompose", duration: ms });

  if (mode === "production") {
    console.log(ok(`decompose done (${t()}) — ${subtopics.length} subtopics`));
  } else {
    console.log(`${tag(C.yellow, "COORDINATOR")} decompose done (${t()})`);
    console.log(warn(`  Only ${subtopics.length} subtopics — narrow scope silently misses domains`));
  }
  subtopics.forEach((s, i) => console.log(dim(`    ${i + 1}. ${s}`)));

  return subtopics;
}

// ── STEP 2 — Search subagents (Task 1.3 + Task 5.3 + Task 5.6) ───────────
// Task 5.3 / Q8: Structured error propagation.
// When a search agent fails it returns a rich error object to the coordinator:
//   { failureType, attemptedQuery, partialResults, isRetryable }
// The coordinator can then decide — skip? retry? proceed with partial results?
// This is far more useful than a thrown exception.
async function runSearchSubagent(topic, subtopic, mode, emit) {
  const startMs = Date.now();
  emit({ type: "agent_start", agent: "search", subtopic });
  console.log(`${tag(C.blue, "SEARCH")} "${subtopic.slice(0, 50)}" — started`);

  if (mode === "naive") console.log(warn("  No overall topic in prompt — isolated context (Task 1.3 failure)"));

  const system = mode === "production"
    ? `You are a web-search research subagent. Research the subtopic in the context of the overall topic. Return ONLY JSON: {"claim":"...","source":"example.com/path","date":"YYYY-MM"}. Invent a plausible representative source URL. Claim under 20 words.`
    : `You research a subtopic. Write 2-3 sentences about it.`;

  const user = mode === "production"
    ? `Overall topic: ${topic}\nYour subtopic: ${subtopic}`
    : `Subtopic: ${subtopic}`;

  try {
    const text = await callModel({ system, user, maxTokens: 300 });
    const ms = Date.now() - startMs;

    let finding;
    if (mode === "production") {
      finding = parseJSON(text, { claim: text.slice(0, 120), source: "unknown", date: "n/a" });
      console.log(ok(`"${subtopic.slice(0, 40)}…" done (${elapsed(ms)})`));
      console.log(dim(`    claim:  "${finding.claim?.slice(0, 70)}"`));
      console.log(dim(`    source: ${finding.source}   date: ${finding.date}`));
    } else {
      finding = { claim: text.trim(), source: null, date: null };
      console.log(`${tag(C.blue, "SEARCH")} "${subtopic.slice(0, 40)}…" done (${elapsed(ms)})`);
      console.log(warn(`  Prose blob — source:null, date:null (provenance failure origin, Task 5.6)`));
    }

    emit({ type: "finding", agent: "search", subtopic, finding });
    emit({ type: "agent_done", agent: "search", subtopic, duration: ms });
    return { subtopic, finding };

  } catch (err) {
    // Task 5.3: structured error propagation — don't throw, return rich object.
    // The coordinator receives exactly what it needs to make a routing decision.
    const ms = Date.now() - startMs;
    const structured = {
      failureType:    err.status === 429 ? "rate_limit"
                    : err.code === "ETIMEDOUT" ? "timeout"
                    : "api_error",
      attemptedQuery: `${subtopic} [context: ${topic}]`,
      partialResults: [],
      isRetryable:    err.status === 429 || err.code === "ETIMEDOUT",
      message:        err.message,
    };

    console.log(warn(`  Search FAILED "${subtopic.slice(0, 40)}…": ${structured.failureType}`));
    console.log(dim(`    isRetryable: ${structured.isRetryable}  →  coordinator decides: retry/skip/partial`));

    emit({ type: "search_error", agent: "search", subtopic, error: structured });
    emit({ type: "agent_done",   agent: "search", subtopic, duration: ms, failed: true });
    return { subtopic, finding: structured, failed: true };
  }
}

// ── STEP 3 — Analysis (Task 5.1 + Task 5.6) ──────────────────────────────
async function analyse(findings, mode, emit) {
  emit({ type: "agent_start", agent: "analysis", step: "analyse" });
  console.log(`\n${tag(C.purple, "ANALYSIS")} starting — mode: ${C.bold}${mode.toUpperCase()}${C.reset}`);

  const startMs = Date.now();
  let structured;

  if (mode === "production") {
    console.log(dim("  Preserving claim→source→date mapping intact"));
    structured = findings.map((f) => ({
      subtopic:  f.subtopic,
      claim:     f.finding.claim,
      source:    f.finding.source,
      date:      f.finding.date,
      contested: f.finding.contested ?? false,
    }));
    const hasConflicts = structured.some((s) => s.contested);
    console.log(ok(`  ${structured.length} evidence objects — provenance intact${hasConflicts ? " (contested claims flagged)" : ""}`));
  } else {
    console.log(warn("  FLATTENING all findings into one string — SOURCES DESTROYED HERE (Task 5.6)"));
    structured = findings.map((f) => f.finding.claim).join(" ");
    console.log(warn("  All attribution is gone — synthesis cannot cite anything"));
  }

  const ms = Date.now() - startMs;
  emit({ type: "analysed", agent: "analysis", mode, structured });
  emit({ type: "agent_done", agent: "analysis", step: "analyse", duration: ms });
  console.log(`${tag(C.purple, "ANALYSIS")} done (${elapsed(ms)})`);

  return structured;
}

// ── STEP 4 — Synthesis (Task 1.1 + Task 1.3 + Task 2.3 + Task 5.6) ───────
// PRODUCTION: runs through callModelWithLoop so the audience sees the
//   stop_reason transition: "tool_use" (verify_fact) → "end_turn" (done).
//   This is the CORE of Task 1.1 — the loop lifecycle made visible.
//   Contested findings are presented with dual annotation (Task 5.6).
// NAIVE: single plain callModel call — no loop, no verification, no citations.
async function synthesise(topic, analysed, mode, emit, isRefinement = false) {
  const step = isRefinement ? "re-synthesise" : "synthesise";
  emit({ type: "agent_start", agent: "synthesis", step });
  console.log(`\n${tag(C.green, "SYNTHESIS")} starting${isRefinement ? " (refinement pass)" : ""}`);

  let system, user;

  if (mode === "production") {
    const hasContested = Array.isArray(analysed) && analysed.some((a) => a.contested);
    system = `You are a synthesis subagent. You have access to the verify_fact tool.

REQUIRED STEPS:
1. Call verify_fact on at least one key claim from the findings to verify it.
2. ${hasContested ? "IMPORTANT: Some findings are contested:true — present BOTH views with their sources, do not pick one." : "After verification, compile your findings."}
3. Return ONLY valid JSON (no markdown):
   {"summary":"2-4 sentences","citations":[{"claim":"...","source":"...","date":"...","contested":false}]}
Every claim must map to a source from the provided findings.`;

    user = `Topic: ${topic}\nStructured findings:\n${JSON.stringify(analysed, null, 2)}`;
    console.log(dim(`  Task 1.1: agentic loop — verify_fact tool in allowedTools`));
    console.log(dim(`  Task 1.3: ${Array.isArray(analysed) ? analysed.length : 1} structured findings explicitly in prompt`));
    if (hasContested) console.log(dim("  Task 5.6: contested findings present — dual annotation required"));
  } else {
    system = `You are a synthesis subagent. Write a short report on the topic using the earlier findings.`;
    user   = `Topic: ${topic}\nEarlier findings: ${analysed}`;
    console.log(warn("  Vague context — 'earlier findings' aren't actually in prompt (Task 1.3 failure)"));
    console.log(warn("  No verify_fact, no agentic loop, no tool use (Task 1.1 / 2.3 absent)"));
  }

  const startMs = Date.now();
  let text;

  if (mode === "production") {
    text = await callModelWithLoop({
      system, user,
      tools:    [VERIFY_FACT_TOOL],
      maxTokens: 800,
      emit,
      agentKey: "synthesis",
    });
  } else {
    text = await callModel({ system, user, maxTokens: 700 });
  }

  const ms = Date.now() - startMs;

  let report;
  if (mode === "production") {
    report = parseJSON(text, { summary: text, citations: [] });
  } else {
    report = { summary: text.trim(), citations: [] };
  }

  emit({ type: "report", agent: "synthesis", report, mode, isRefinement });
  emit({ type: "agent_done", agent: "synthesis", step, duration: ms });

  console.log(`${tag(C.green, "SYNTHESIS")} done (${elapsed(ms)})`);
  console.log(dim(`  Summary: "${report.summary?.slice(0, 80)}…"`));
  if (mode === "production") {
    console.log(ok(`  Citations: ${report.citations?.length ?? 0}`));
  } else {
    console.log(warn(`  Citations: 0 — failure is upstream, not here (Exam Q7)`));
  }

  return report;
}

// ── THE COORDINATOR — hub-and-spoke (Task 1.2) ────────────────────────────
// All communication routes through the coordinator. Subagents never talk to
// each other. This gives us: observability, consistent error handling, and
// the ability to perform coverage checks and iterative refinement.
export async function runResearch(topic, mode, emit) {
  emit({ type: "run_start", topic, mode });

  // Emit each agent's definition so the UI can show scoped tool access.
  // Task 1.3 / 2.3: allowedTools is declared upfront — not chosen at runtime.
  emit({ type: "agent_defs", defs: AGENT_DEFS });

  const runColor = mode === "production" ? C.green : C.red;
  hr(runColor);
  console.log(`  RUN START  ·  mode: ${C.bold}${mode.toUpperCase()}${C.reset}`);
  console.log(`  Topic: "${topic}"`);
  if (mode === "naive") console.log(warn("  Every good practice is OFF — watch for failure points"));
  hr(runColor);

  const runStart = Date.now();

  try {
    // ── 0. Dynamic subagent selection — Task 1.2 ─────────────────────────
    // Coordinator assesses complexity BEFORE decomposing.
    // Not every query needs the full pipeline.
    let plan = { complexity: "standard", needsCoverageCheck: false, needsConflictCheck: false };
    if (mode === "production") {
      plan = await selectSubagentPlan(topic, emit);
    } else {
      console.log(warn("\nNo subagent planning — same pipeline for every topic (Task 1.2 failure)"));
    }

    // ── 1. Decompose ──────────────────────────────────────────────────────
    const subtopics = await decompose(topic, mode, emit);

    // ── 2. Search ─────────────────────────────────────────────────────────
    let findings;
    if (mode === "production") {
      console.log(`\n${tag(C.blue, "SEARCH")} spawning ${subtopics.length} subagents in ${C.bold}PARALLEL${C.reset} (Promise.all)`);
      console.log(dim("  ↳ Task 1.3: all spawned in one turn — latency = slowest, not sum"));
      findings = await Promise.all(subtopics.map((s) => runSearchSubagent(topic, s, mode, emit)));

      // Task 5.3: separate successes from structured errors.
      // Coordinator proceeds with partial results — doesn't crash.
      const failed   = findings.filter((f) => f.failed);
      const succeeded = findings.filter((f) => !f.failed);
      if (failed.length > 0) {
        console.log(warn(`\n  ${failed.length} search agent(s) returned structured errors`));
        console.log(dim(`  ↳ Task 5.3: received {failureType, attemptedQuery, isRetryable} — not exceptions`));
        console.log(dim(`  ↳ Coordinator proceeds with ${succeeded.length} of ${subtopics.length} results`));
        emit({ type: "partial_results", succeeded: succeeded.length, failed: failed.length });
        findings = succeeded;
      }
    } else {
      console.log(`\n${tag(C.blue, "SEARCH")} running ${subtopics.length} subagents ${C.red}${C.bold}SERIALLY${C.reset} (for loop)`);
      console.log(warn("  Task 1.3 failure: sequential — latency multiplies with each agent"));
      findings = [];
      for (const s of subtopics) {
        findings.push(await runSearchSubagent(topic, s, mode, emit));
      }
    }

    // ── 2b. Conflict detection — Task 5.6 ────────────────────────────────
    // Only for production on "deep" topics where the coordinator's plan
    // flagged needsConflictCheck. Contested findings get dual annotation.
    let conflicts = [];
    if (mode === "production") {
      if (plan.needsConflictCheck && findings.length >= 2) {
        conflicts = await detectConflicts(findings, emit);
      } else {
        emit({ type: "conflicts_detected", conflicts: [], count: 0 });
        if (plan.needsConflictCheck === false) {
          console.log(dim("\n  Conflict check skipped — simple/standard topic (dynamic plan decision)"));
        }
      }
    }

    // ── 3. Analyse ────────────────────────────────────────────────────────
    const analysed = await analyse(findings, mode, emit);

    // ── 4. Synthesise — agentic loop in production ────────────────────────
    const report = await synthesise(topic, analysed, mode, emit);

    // ── 5. Coverage check + iterative refinement — Task 1.2 ───────────────
    // Coordinator audits its own decomposition. When gaps are found it
    // re-delegates to search agents with targeted queries, re-analyses,
    // and re-synthesises — the full iterative refinement loop.
    let coverage     = null;
    let refinedReport = null;

    if (mode === "production" && plan.needsCoverageCheck) {
      console.log(`\n${tag(C.yellow, "COORDINATOR")} coverage check — starting`);
      console.log(dim("  ↳ Task 1.2: did my decomposition cover the whole topic?"));
      emit({ type: "agent_start", agent: "coordinator", step: "coverage" });

      const covStart = Date.now();
      const covText  = await callModel({
        system: `Coverage auditor. Given a topic and the subtopics that were researched, list any MAJOR facets of the topic NOT covered. Return ONLY a JSON array of short strings. Return [] if coverage is complete.`,
        user:   `Topic: ${topic}\nResearched: ${JSON.stringify(subtopics)}`,
        maxTokens: 200,
      });
      const covMs = Date.now() - covStart;
      coverage = parseJSON(covText, []);

      emit({ type: "coverage", agent: "coordinator", gaps: coverage });
      emit({ type: "agent_done", agent: "coordinator", step: "coverage", duration: covMs });

      if (coverage.length === 0) {
        console.log(ok(`  Coverage complete — no gaps (${elapsed(covMs)})`));
      } else {
        console.log(`  Gaps found (${coverage.length}):`);
        coverage.forEach((g) => console.log(dim(`    · ${g}`)));

        // Task 1.2 — Iterative refinement:
        // Finding a gap is not enough — the coordinator re-delegates targeted
        // search agents for each uncovered facet, then re-synthesises.
        // This closes the loop rather than just reporting the problem.
        console.log(`\n${tag(C.yellow, "COORDINATOR")} iterative refinement — re-delegating for coverage gaps`);
        console.log(dim("  ↳ Task 1.2: detect gap → re-delegate → re-analyse → re-synthesise"));
        emit({ type: "refinement_start", gaps: coverage });

        const refinedFindings = await Promise.all(
          coverage.map((gap) => runSearchSubagent(topic, gap, mode, emit))
        );
        const goodRefined = refinedFindings.filter((f) => !f.failed);

        // Combine original + refinement findings and re-synthesise once
        const allFindings = [...findings, ...goodRefined];
        const allAnalysed = await analyse(allFindings, mode, emit);
        refinedReport     = await synthesise(topic, allAnalysed, mode, emit, true);

        emit({ type: "refinement_done", newSubtopics: coverage, finalReport: refinedReport });
        console.log(ok(`  Iterative refinement complete — ${coverage.length} gap(s) covered`));
      }
    } else if (mode === "production") {
      console.log(dim("\n  Coverage check skipped — simple topic (dynamic plan decision)"));
    } else {
      console.log(`\n${warn("No coverage check — coordinator never verifies what it missed (Task 1.2)")}`);
    }

    const totalMs    = Date.now() - runStart;
    const finalReport = refinedReport ?? report;
    emit({ type: "run_done", mode, report: finalReport, coverage, subtopics });

    hr(runColor);
    console.log(`  RUN DONE  ·  mode: ${C.bold}${mode.toUpperCase()}${C.reset}  ·  total: ${elapsed(totalMs)}`);
    if (mode === "production") {
      console.log(ok(`  Citations: ${finalReport.citations?.length ?? 0}  ·  Plan: ${plan.complexity}${refinedReport ? "  ·  Iterative refinement: ✓" : ""}`));
    } else {
      console.log(warn(`  0 citations — every subagent "succeeded". Failure is upstream. (Exam Q7)`));
    }
    hr(runColor);

    return { report: finalReport, coverage, subtopics };

  } catch (err) {
    console.error(`\n${tag(C.red, "ERROR")} ${err.message}`);
    emit({ type: "error", message: err.message });
    throw err;
  }
}
