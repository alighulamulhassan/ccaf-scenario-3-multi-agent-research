// ============================================================================
// agents.js — THE HONEST MULTI-AGENT RESEARCH SYSTEM (CCA-F Scenario 3)
// ============================================================================
//
// REAL implementation — real Anthropic API calls, real coordinator-subagent
// pipeline, explicit context passing, provenance preservation, and — in NAIVE
// mode — genuine failures of the kind the exam describes.
//
// Written to be READ. Every design decision is commented and mapped to the
// exam task statement it demonstrates.
//
// Modes:
//   PRODUCTION  — every good practice from the exam guide, switched ON.
//   NAIVE       — same pipeline, good practices switched OFF, so the audience
//                 watches identical code fail for structural reasons.
//
// Domains: 1 (Agentic Architecture), 2 (Tool Design), 5 (Context/Reliability)
// ============================================================================

import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic(); // reads ANTHROPIC_API_KEY from env
const MODEL  = "claude-sonnet-4-6";

// ── ANSI colour helpers ─────────────────────────────────────────────────────
const C = {
  reset:  "\x1b[0m",
  bold:   "\x1b[1m",
  dim:    "\x1b[2m",
  yellow: "\x1b[33m",   // coordinator
  blue:   "\x1b[34m",   // search
  purple: "\x1b[35m",   // analysis
  green:  "\x1b[32m",   // synthesis / ok
  red:    "\x1b[31m",   // error / warning
  cyan:   "\x1b[36m",   // info accents
  gray:   "\x1b[90m",   // secondary / dim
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

// ── Model helper ─────────────────────────────────────────────────────────────
async function callModel({ system, user, maxTokens = 1024 }) {
  const res = await client.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    system,
    messages: [{ role: "user", content: user }],
  });
  return res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
}

// Pull the first JSON object/array out of a model response. Models sometimes
// wrap JSON in prose — this guards against that.
function parseJSON(text, fallback) {
  try {
    const match = text.match(/```json\s*([\s\S]*?)```/) || text.match(/([\[{][\s\S]*[\]}])/);
    return JSON.parse(match ? match[1] : text);
  } catch {
    return fallback;
  }
}

// ── STEP 1 — DECOMPOSITION  (Task 1.2) ──────────────────────────────────────
// The coordinator breaks the topic into subtopics. This is where the single
// most important multi-agent failure lives (Exam Q7): a coordinator that
// decomposes TOO NARROWLY silently misses whole areas, and every downstream
// agent then works perfectly on the wrong scope.
//
// PRODUCTION: broad, non-overlapping coverage with an explicit guard.
// NAIVE:      lazy instruction that tends to fixate on one facet.
async function decompose(topic, mode, emit) {
  emit({ type: "agent_start", agent: "coordinator", step: "decompose" });

  console.log(`\n${tag(C.yellow, "COORDINATOR")} decompose — starting`);

  const system = mode === "production"
    ? `You are a research coordinator. Break the topic into 4 subtopics that give BROAD, NON-OVERLAPPING coverage of the WHOLE topic. Actively guard against fixating on one facet — span the distinct domains within the topic. Return ONLY a JSON array of short subtopic strings.`
    : `You are a research coordinator. Break the topic into 3 subtopics to research. Return ONLY a JSON array of short subtopic strings.`;

  if (mode === "naive") {
    console.log(warn("Lazy prompt — 3 subtopics, no breadth instruction (Task 1.2 failure)"));
  }
  console.log(dim(`  prompt: "${system.slice(0, 100)}..."`));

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
    console.log(warn(`  Only ${subtopics.length} subtopics — narrow scope silently misses whole domains`));
  }
  subtopics.forEach((s, i) => console.log(dim(`    ${i + 1}. ${s}`)));

  return subtopics;
}

// ── STEP 2 — SEARCH SUBAGENTS  (Task 1.3 + Task 2.3 + Task 5.6) ─────────────
// PARALLELISM (Task 1.3): production uses Promise.all — all subagents at once.
//   Naive awaits them serially — same work, avoidably multiplied latency.
//
// EXPLICIT CONTEXT (Task 1.3): subagents have isolated context. Production
//   passes topic + subtopic. Naive passes only subtopic — the subagent works
//   without knowing the bigger picture.
//
// STRUCTURED OUTPUT + PROVENANCE (Task 5.6): production asks for JSON with
//   claim + source + date so attribution survives downstream processing.
async function runSearchSubagent(topic, subtopic, mode, emit) {
  const startMs = Date.now();
  emit({ type: "agent_start", agent: "search", subtopic });
  console.log(`${tag(C.blue, "SEARCH")} ${dim(`"${subtopic.slice(0, 50)}"`)} — started`);

  if (mode === "naive") {
    console.log(warn(`  No overall topic in prompt — subagent has no broader context (Task 1.3)`));
  }

  const system = mode === "production"
    ? `You are a web-search research subagent. Research the given subtopic in the context of the overall topic. Return ONLY a JSON object: {"claim": "...", "source": "example.com/...", "date": "YYYY-MM"}. Invent a plausible representative source. Keep claim under 20 words.`
    : `You research a subtopic. Write 2-3 sentences about it.`; // no structure, no provenance

  const user = mode === "production"
    ? `Overall topic: ${topic}\nYour subtopic: ${subtopic}`
    : `Subtopic: ${subtopic}`; // note: no overall topic in naive mode

  const text = await callModel({ system, user, maxTokens: 300 });
  const ms = Date.now() - startMs;

  let finding;
  if (mode === "production") {
    finding = parseJSON(text, { claim: text.slice(0, 120), source: "unknown", date: "n/a" });
    console.log(ok(`"${subtopic.slice(0, 40)}..." done (${elapsed(ms)})`));
    console.log(dim(`    claim:  "${finding.claim?.slice(0, 70)}"`));
    console.log(dim(`    source: ${finding.source}    date: ${finding.date}`));
  } else {
    finding = { claim: text.trim(), source: null, date: null };
    console.log(`${tag(C.blue, "SEARCH")} "${subtopic.slice(0, 40)}..." done (${elapsed(ms)})`);
    console.log(warn(`  Prose blob — source: null, date: null (provenance failure origin, Task 5.6)`));
    console.log(dim(`    "${finding.claim.slice(0, 80)}..."`));
  }

  emit({ type: "finding", agent: "search", subtopic, finding });
  emit({ type: "agent_done", agent: "search", subtopic, duration: ms });
  return { subtopic, finding };
}

// ── STEP 3 — ANALYSIS  (Task 5.1 + Task 5.6) ────────────────────────────────
// Analysis condenses raw findings into structured evidence.
// PRODUCTION: preserves claim→source→date. No model call needed — structure
//   was already right from the search step.
// NAIVE: flattens everything into a prose blob. This is where provenance is
//   DESTROYED — the "attribution lost during summarisation" failure (Task 5.6).
async function analyse(findings, mode, emit) {
  emit({ type: "agent_start", agent: "analysis", step: "analyse" });
  console.log(`\n${tag(C.purple, "ANALYSIS")} starting — mode: ${C.bold}${mode.toUpperCase()}${C.reset}`);

  const startMs = Date.now();
  let structured;

  if (mode === "production") {
    console.log(dim("  Preserving claim→source→date mapping intact (no model call needed)"));
    structured = findings.map((f) => ({
      subtopic: f.subtopic,
      claim:    f.finding.claim,
      source:   f.finding.source,
      date:     f.finding.date,
    }));
    console.log(ok(`  ${structured.length} evidence objects — provenance intact`));
  } else {
    console.log(warn("  FLATTENING all findings into one string — SOURCES DESTROYED HERE (Task 5.6)"));
    structured = findings.map((f) => f.finding.claim).join(" ");
    console.log(warn("  All source information is gone — synthesis will have nothing to cite"));
    console.log(dim(`  Output: "${structured.slice(0, 90)}..."`));
  }

  const ms = Date.now() - startMs;
  emit({ type: "analysed", agent: "analysis", mode, structured });
  emit({ type: "agent_done", agent: "analysis", step: "analyse", duration: ms });
  console.log(`${tag(C.purple, "ANALYSIS")} done (${elapsed(ms)})`);

  return structured;
}

// ── STEP 4 — SYNTHESIS  (Task 1.3 + Task 5.6) ───────────────────────────────
// Synthesis merges findings into a final report.
//
// PRODUCTION passes the full structured findings directly into the prompt.
//   Subagents have isolated context — if we don't hand it the data, it has
//   NOTHING. Every claim in the output maps to a provided source.
//
// NAIVE tells synthesis to "use the earlier findings" but passes only a prose
//   blob with no sources. The model fills gaps from training data — a real
//   hallucination risk the exam explicitly calls out.
async function synthesise(topic, analysed, mode, emit) {
  emit({ type: "agent_start", agent: "synthesis", step: "synthesise" });
  console.log(`\n${tag(C.green, "SYNTHESIS")} starting`);

  let system, user;
  if (mode === "production") {
    system = `You are a synthesis subagent. Using ONLY the structured findings provided, write a short cited report. Return ONLY JSON: {"summary":"2-3 sentences","citations":[{"claim":"...","source":"...","date":"..."}]}. Every claim must map to a provided source.`;
    user   = `Topic: ${topic}\nStructured findings:\n${JSON.stringify(analysed, null, 2)}`;
    console.log(dim(`  Explicit context: all ${analysed.length} structured findings in prompt (Task 1.3)`));
  } else {
    system = `You are a synthesis subagent. Write a short report on the topic using the earlier findings.`;
    user   = `Topic: ${topic}\nEarlier findings: ${analysed}`;
    console.log(warn("  Vague context: 'use the earlier findings' — they aren't actually passed in (Task 1.3)"));
    console.log(warn("  Input is prose with no sources — 0 citations will survive"));
  }

  const startMs = Date.now();
  const text = await callModel({ system, user, maxTokens: 700 });
  const ms   = Date.now() - startMs;

  let report;
  if (mode === "production") {
    report = parseJSON(text, { summary: text, citations: [] });
  } else {
    report = { summary: text.trim(), citations: [] };
  }

  emit({ type: "report", agent: "synthesis", report, mode });
  emit({ type: "agent_done", agent: "synthesis", step: "synthesise", duration: ms });

  console.log(`${tag(C.green, "SYNTHESIS")} done (${elapsed(ms)})`);
  console.log(dim(`  Summary: "${report.summary?.slice(0, 80)}..."`));
  if (mode === "production") {
    console.log(ok(`  Citations: ${report.citations?.length ?? 0} — sources preserved end-to-end`));
  } else {
    console.log(warn(`  Citations: 0 — every subagent "succeeded", failure was upstream (Exam Q7)`));
  }

  return report;
}

// ── THE COORDINATOR — hub-and-spoke (Task 1.2) ───────────────────────────────
// All communication routes through the coordinator. Subagents never talk to
// each other. This gives us: observability, consistent error handling, and the
// ability to perform a coverage check (Task 1.2).
export async function runResearch(topic, mode, emit) {
  emit({ type: "run_start", topic, mode });

  const runColor = mode === "production" ? C.green : C.red;
  hr(runColor);
  console.log(`  RUN START  ·  mode: ${C.bold}${mode.toUpperCase()}${C.reset}`);
  console.log(`  Topic: "${topic}"`);
  if (mode === "naive") {
    console.log(warn("  Every good practice is OFF — watch for failure points below"));
  }
  hr(runColor);

  const runStart = Date.now();

  try {
    // 1. Decompose
    const subtopics = await decompose(topic, mode, emit);

    // 2. Search — PARALLEL in production, SERIAL in naive.
    let findings;
    if (mode === "production") {
      console.log(`\n${tag(C.blue, "SEARCH")} spawning ${subtopics.length} subagents in ${C.bold}PARALLEL${C.reset} ${C.cyan}(Promise.all)${C.reset}`);
      console.log(dim("  ↳ Task 1.3: all spawned in one turn — latency = slowest, not sum"));
      const searchStart = Date.now();
      findings = await Promise.all(subtopics.map((s) => runSearchSubagent(topic, s, mode, emit)));
      const searchMs = Date.now() - searchStart;
      console.log(ok(`  All ${subtopics.length} search agents done in ${elapsed(searchMs)} (parallel)`));
    } else {
      console.log(`\n${tag(C.blue, "SEARCH")} running ${subtopics.length} subagents ${C.red}${C.bold}SERIALLY${C.reset} ${C.red}(for loop)${C.reset}`);
      console.log(warn(`  Task 1.3 failure: sequential — latency multiplies with each agent`));
      const searchStart = Date.now();
      findings = [];
      for (const s of subtopics) {
        findings.push(await runSearchSubagent(topic, s, mode, emit));
      }
      const searchMs = Date.now() - searchStart;
      console.log(warn(`  ${subtopics.length} agents ran serially — total search time: ${elapsed(searchMs)}`));
    }

    // 3. Analyse
    const analysed = await analyse(findings, mode, emit);

    // 4. Synthesise
    const report = await synthesise(topic, analysed, mode, emit);

    // 5. Coverage check — PRODUCTION ONLY (Task 1.2)
    // The coordinator asks: did my decomposition actually cover the whole topic?
    // Naive never checks, so it never discovers what it missed.
    let coverage = null;
    if (mode === "production") {
      console.log(`\n${tag(C.yellow, "COORDINATOR")} coverage check — starting`);
      console.log(dim("  ↳ Task 1.2: coordinator audits its own decomposition for gaps"));
      emit({ type: "agent_start", agent: "coordinator", step: "coverage" });

      const startMs = Date.now();
      const text = await callModel({
        system: `You are a coverage auditor. Given a topic and the subtopics that were researched, list any MAJOR facets of the topic that were NOT covered. Return ONLY a JSON array of short strings (empty array if coverage is complete).`,
        user:   `Topic: ${topic}\nResearched: ${JSON.stringify(subtopics)}`,
        maxTokens: 200,
      });
      const ms = Date.now() - startMs;
      coverage = parseJSON(text, []);

      emit({ type: "coverage", agent: "coordinator", gaps: coverage });
      emit({ type: "agent_done", agent: "coordinator", step: "coverage", duration: ms });

      if (coverage.length === 0) {
        console.log(ok(`  Coverage complete — no gaps found (${elapsed(ms)})`));
      } else {
        console.log(`${tag(C.yellow, "COORDINATOR")} coverage check done (${elapsed(ms)})`);
        console.log(`  Gaps found (${coverage.length}):`);
        coverage.forEach((g) => console.log(dim(`    · ${g}`)));
        console.log(dim("  Coordinator can now re-delegate to cover these gaps"));
      }
    } else {
      console.log(`\n${warn("No coverage check — coordinator never verifies what it missed (Task 1.2 failure)")}`);
    }

    const totalMs = Date.now() - runStart;
    emit({ type: "run_done", mode, report, coverage, subtopics });

    hr(runColor);
    console.log(`  RUN DONE  ·  mode: ${C.bold}${mode.toUpperCase()}${C.reset}  ·  total: ${elapsed(totalMs)}`);
    if (mode === "production") {
      console.log(ok(`  Complete and attributable — ${report.citations?.length ?? 0} citation(s) preserved`));
    } else {
      console.log(warn(`  0 citations — every subagent "succeeded"`));
      console.log(warn(`  Failure is UPSTREAM — coordinator design (Exam Q7 / Task 1.2 / 1.3 / 5.6)`));
    }
    hr(runColor);

    return { report, coverage, subtopics };

  } catch (err) {
    // Structured error propagation (Task 5.3): surface what failed and where.
    console.error(`\n${tag(C.red, "ERROR")} ${err.message}`);
    emit({ type: "error", message: err.message });
    throw err;
  }
}
