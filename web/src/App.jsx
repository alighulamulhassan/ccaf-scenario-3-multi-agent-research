import React, { useState, useRef, useCallback } from "react";

const COLORS = {
  coordinator: "#BA7517",
  search:      "#378ADD",
  analysis:    "#7F77DD",
  synthesis:   "#1D9E75",
  fail:        "#E24B4A",
  refinement:  "#C86DD4",
  line:        "#9a9a9a",
};

const STATE = { IDLE: "idle", ACTIVE: "active", DONE: "done", FAILED: "failed" };

// ── Live narration — every key event gets a teaching note ─────────────────
function pickNarration(ev, mode) {
  const prod = mode === "production";
  switch (ev.type) {

    case "run_start":
      return prod
        ? { text: "Pipeline starting. Watch for: dynamic planning, broad decomposition, parallel spawning, agentic loop, conflict detection, iterative refinement.", ref: "Domains 1 + 2 + 5" }
        : { text: "Naive mode: same code, every good practice OFF. Every subagent will 'succeed' — the failure is structural, upstream.", ref: "Exam Q7 setup" };

    case "subagent_plan":
      return { text: `Coordinator assessed complexity: "${ev.plan.complexity}". ${ev.plan.rationale}. This decides which agents and pipeline stages to invoke — not every query needs the full pipeline.`, ref: "Task 1.2" };

    case "decomposed":
      return prod
        ? { text: `Coordinator produced ${ev.subtopics.length} broad subtopics with an explicit breadth guard. Exam Q7: decompose too narrowly and every downstream agent succeeds on the wrong scope.`, ref: "Task 1.2" }
        : { text: `Only ${ev.subtopics.length} subtopics, lazy instruction. Whole domains silently unresearched. No error. No warning. Invisible until you read the final report.`, ref: "Task 1.2 ⚠" };

    case "agent_start":
      if (ev.agent === "coordinator" && ev.step === "plan")
        return { text: "Coordinator running pre-flight: analysing query complexity to decide which agents and stages are needed. Dynamic selection — not a fixed pipeline.", ref: "Task 1.2" };
      if (ev.agent === "search")
        return prod
          ? { text: "Subagents spawned simultaneously via Promise.all. Latency = slowest agent, not the sum. Real equivalent: coordinator emits multiple Task tool calls in a single turn.", ref: "Task 1.3" }
          : { text: "Subagents running one at a time in a for loop — avoidably multiplied latency. And each gets no overall topic context (isolated subagent context failure).", ref: "Task 1.3 ⚠" };
      if (ev.agent === "analysis")
        return prod
          ? { text: "Analysis preserves claim→source→date mapping intact. Contested findings are flagged for dual annotation in synthesis.", ref: "Task 5.1 / 5.6" }
          : { text: "Analysis flattening all findings into one string. Sources destroyed here. After this point synthesis cannot attribute anything, even if it tries.", ref: "Task 5.6 ⚠" };
      if (ev.agent === "synthesis")
        return prod
          ? { text: "Synthesis agent starts its agentic loop. Watch stop_reason: 'tool_use' → verify_fact executes → loop continues → 'end_turn' → agent done.", ref: "Task 1.1 / 2.3" }
          : { text: "Synthesis receives a prose blob and vague instructions. No loop, no tool use, no verification. Single call, 0 citations.", ref: "Task 1.1 / 2.3 ⚠" };
      if (ev.agent === "coordinator" && ev.step === "coverage")
        return { text: "Coordinator audits its own decomposition: 'Did I miss any major areas?' Self-check closes the loop. Absent in naive mode.", ref: "Task 1.2" };
      return null;

    case "finding":
      return prod
        ? { text: "Search subagent returned structured JSON: claim + source + date. Provenance is explicit here so it survives all downstream processing.", ref: "Task 5.6" }
        : { text: "Prose blob returned — source: null, date: null. Provenance failure originates here, surfaces only when synthesis produces a report with nothing to cite.", ref: "Task 5.6 ⚠" };

    case "loop_tick":
      if (!ev.stop_reason) return null;
      if (ev.stop_reason === "tool_use")
        return { text: `Agentic loop iteration ${ev.iteration}: stop_reason = "tool_use". Agent is pausing to call a tool. After results are returned, the loop resumes.`, ref: "Task 1.1" };
      if (ev.stop_reason === "end_turn")
        return { text: `Agentic loop complete after ${ev.iteration} iteration(s). stop_reason = "end_turn" — agent has finished and returned its final output.`, ref: "Task 1.1 ✓" };
      return null;

    case "tool_call":
      return { text: `verify_fact called inline by synthesis agent — checking: "${ev.input?.claim?.slice(0, 60)}". Simple lookups stay inside the agent; complex/contested ones escalate to the coordinator.`, ref: "Task 2.3" };

    case "tool_result":
      return { text: `verify_fact returned: confidence ${ev.result?.confidence} — "${ev.result?.note}". Loop continues back to the model with this result appended to the conversation.`, ref: "Task 2.3 / 1.1" };

    case "conflicts_detected":
      return ev.count > 0
        ? { text: `${ev.count} conflicting claim(s) detected. Both views will be annotated with their sources in synthesis — coordinator does not arbitrarily resolve the disagreement.`, ref: "Task 5.6" }
        : { text: "No conflicting claims detected. All search findings are mutually consistent.", ref: "Task 5.6 ✓" };

    case "partial_results":
      return { text: `${ev.failed} search agent(s) returned structured errors (failureType, attemptedQuery, isRetryable). Coordinator proceeds with ${ev.succeeded} partial results rather than crashing.`, ref: "Task 5.3 / Q8" };

    case "search_error":
      return { text: `Search agent failed with failureType="${ev.error?.failureType}", isRetryable=${ev.error?.isRetryable}. This structured object lets the coordinator decide: retry, skip, or proceed partial.`, ref: "Task 5.3 / Q8" };

    case "refinement_start":
      return { text: `Coverage gaps found: ${ev.gaps.join(", ")}. Coordinator re-delegates targeted search agents for each gap, then re-analyses and re-synthesises. Iterative refinement loop.`, ref: "Task 1.2" };

    case "coverage":
      return ev.gaps.length > 0
        ? { text: `Coverage check found ${ev.gaps.length} uncovered facet(s). Coordinator will now re-delegate to fill them — this is the second half of Task 1.2.`, ref: "Task 1.2" }
        : { text: "Coverage check: complete. No major facets missed. Decomposition was sufficiently broad.", ref: "Task 1.2 ✓" };

    case "run_done":
      return prod
        ? { text: "Pipeline complete. Citations preserved end-to-end: dynamic plan → broad decomposition → parallel search → agentic loop synthesis → coverage audit → iterative refinement.", ref: "✓ Production" }
        : { text: "0 citations. Every subagent 'succeeded'. The failure was in coordinator design, not execution. This is Exam Q7: the error is upstream, invisible in the subagent results.", ref: "Tasks 1.2/1.3/5.6 ⚠" };

    default:
      return null;
  }
}

function elapsedLabel(ms) {
  if (ms === undefined) return null;
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

export default function App() {
  const [mode,  setMode]  = useState("production");
  const [topic, setTopic] = useState("Impact of AI on creative industries");
  const [running, setRunning] = useState(false);

  // Core pipeline state
  const [subtopics,     setSubtopics]     = useState([]);
  const [coordState,    setCoordState]    = useState(STATE.IDLE);
  const [coverageState, setCoverageState] = useState(STATE.IDLE);
  const [searchStates,  setSearchStates]  = useState({});
  const [findings,      setFindings]      = useState({});
  const [analysisState, setAnalysisState] = useState(STATE.IDLE);
  const [analysedData,  setAnalysedData]  = useState(null);
  const [synthState,    setSynthState]    = useState(STATE.IDLE);
  const [report,        setReport]        = useState(null);
  const [coverage,      setCoverage]      = useState(null);
  const [log,           setLog]           = useState([]);
  const [error,         setError]         = useState(null);
  const [selectedNode,  setSelectedNode]  = useState(null);
  const [narration,     setNarration]     = useState(null);

  // Timing
  const [durations,    setDurations]    = useState({});
  const startTimesRef = useRef({});

  // New: Task 1.1 — agentic loop tracking
  const [loopTicks,     setLoopTicks]     = useState([]);
  const [synthToolCalls, setSynthToolCalls] = useState([]);

  // New: Task 1.2 — dynamic subagent plan + iterative refinement
  const [subagentPlan,         setSubagentPlan]         = useState(null);
  const [refinementSubtopics,  setRefinementSubtopics]  = useState([]);
  const [refinementStates,     setRefinementStates]     = useState({});
  const [refinementFindings,   setRefinementFindings]   = useState({});
  // Ref version so the SSE closure always sees the current value
  const refinementSubtopicsRef = useRef([]);

  // New: Task 1.3 / 2.3 — agent definitions (allowedTools)
  const [agentDefs, setAgentDefs] = useState(null);

  // New: Task 5.3 — structured errors
  const [partialResults, setPartialResults] = useState(null);
  const [searchErrors,   setSearchErrors]   = useState({});

  // New: Task 5.6 — conflict detection
  const [conflicts, setConflicts] = useState(null);

  const esRef = useRef(null);

  const reset = useCallback(() => {
    if (esRef.current) esRef.current.close();
    setSubtopics([]);
    setCoordState(STATE.IDLE);
    setCoverageState(STATE.IDLE);
    setSearchStates({});
    setFindings({});
    setAnalysisState(STATE.IDLE);
    setAnalysedData(null);
    setSynthState(STATE.IDLE);
    setReport(null);
    setCoverage(null);
    setLog([]);
    setError(null);
    setRunning(false);
    setSelectedNode(null);
    setNarration(null);
    setDurations({});
    startTimesRef.current = {};
    setLoopTicks([]);
    setSynthToolCalls([]);
    setSubagentPlan(null);
    setRefinementSubtopics([]);
    setRefinementStates({});
    setRefinementFindings({});
    refinementSubtopicsRef.current = [];
    setAgentDefs(null);
    setPartialResults(null);
    setSearchErrors({});
    setConflicts(null);
  }, []);

  const pushLog = (line) => setLog((l) => [...l, line]);

  const recordStart = (key) => { startTimesRef.current[key] = Date.now(); };
  const recordDone  = (key) => {
    const ms = Date.now() - (startTimesRef.current[key] ?? Date.now());
    setDurations((d) => ({ ...d, [key]: ms }));
  };

  const nodeKey = (ev) => {
    if (ev.agent === "search") return `search:${ev.subtopic}`;
    if (ev.agent === "coordinator") return ev.step === "coverage" ? "coverage" : "coordinator";
    return ev.agent;
  };

  const run = useCallback(() => {
    reset();
    setRunning(true);
    setCoordState(STATE.ACTIVE);

    const url = `/research?topic=${encodeURIComponent(topic)}&mode=${mode}`;
    const es  = new EventSource(url);
    esRef.current = es;

    es.onmessage = (e) => {
      const ev = JSON.parse(e.data);

      const n = pickNarration(ev, mode);
      if (n) setNarration(n);

      switch (ev.type) {

        // ── Task 1.3 / 2.3 — agent definitions ─────────────────────────
        case "agent_defs":
          setAgentDefs(ev.defs);
          break;

        // ── Task 1.2 — dynamic subagent plan ────────────────────────────
        case "subagent_plan":
          setSubagentPlan(ev.plan);
          pushLog(`📋 plan: ${ev.plan.complexity} — ${ev.plan.rationale}`);
          break;

        case "agent_start":
          recordStart(nodeKey(ev));
          if (ev.agent === "coordinator") {
            if (ev.step === "coverage") setCoverageState(STATE.ACTIVE);
            else                        setCoordState(STATE.ACTIVE);
          }
          if (ev.agent === "analysis")  setAnalysisState(STATE.ACTIVE);
          if (ev.agent === "synthesis") setSynthState(STATE.ACTIVE);
          if (ev.agent === "search") {
            // Use the ref to avoid stale closure — refinementSubtopics updates mid-stream
            const isRef = refinementSubtopicsRef.current.includes(ev.subtopic);
            if (isRef) {
              setRefinementStates((s) => ({ ...s, [ev.subtopic]: STATE.ACTIVE }));
            } else {
              setSearchStates((s) => ({ ...s, [ev.subtopic]: STATE.ACTIVE }));
            }
          }
          pushLog(`▶ ${ev.agent}${ev.subtopic ? ` · ${ev.subtopic}` : ""}${ev.step ? ` · ${ev.step}` : ""}`);
          break;

        case "decomposed":
          setSubtopics(ev.subtopics);
          setSearchStates(Object.fromEntries(ev.subtopics.map((s) => [s, STATE.IDLE])));
          pushLog(`⊟ decomposed → ${ev.subtopics.length} subtopics`);
          break;

        case "finding":
          // Could be first pass or refinement pass
          setFindings((f) => ({ ...f, [ev.subtopic]: ev.finding }));
          setRefinementFindings((f) => ({ ...f, [ev.subtopic]: ev.finding }));
          break;

        case "analysed":
          if (ev.structured !== undefined) setAnalysedData(ev.structured);
          break;

        // ── Task 1.1 — agentic loop ─────────────────────────────────────
        case "loop_tick":
          setLoopTicks((t) => [...t, ev]);
          if (ev.stop_reason === "tool_use")
            pushLog(`🔄 loop i=${ev.iteration}  stop_reason=tool_use`);
          if (ev.stop_reason === "end_turn")
            pushLog(`✓  loop i=${ev.iteration}  stop_reason=end_turn — agent done`);
          break;

        // ── Task 2.3 — verify_fact tool call ────────────────────────────
        case "tool_call":
          setSynthToolCalls((t) => [...t, { type: "call", tool: ev.tool, input: ev.input }]);
          pushLog(`🔧 tool_use: ${ev.tool}("${ev.input?.claim?.slice(0, 40)}")`);
          break;

        case "tool_result":
          setSynthToolCalls((t) => [...t, { type: "result", tool: ev.tool, result: ev.result }]);
          pushLog(`   → confidence: ${ev.result?.confidence}  verified: ${ev.result?.verified}`);
          break;

        case "loop_done":
          break;

        // ── Task 5.3 — structured error propagation ─────────────────────
        case "search_error":
          setSearchErrors((e) => ({ ...e, [ev.subtopic]: ev.error }));
          setSearchStates((s) => ({ ...s, [ev.subtopic]: STATE.FAILED }));
          pushLog(`✗  search error · ${ev.subtopic} · failureType: ${ev.error?.failureType}`);
          break;

        case "partial_results":
          setPartialResults(ev);
          pushLog(`⚠  partial: ${ev.succeeded} succeeded, ${ev.failed} failed — coordinator continues`);
          break;

        // ── Task 5.6 — conflict detection ───────────────────────────────
        case "conflicts_detected":
          setConflicts(ev.conflicts);
          if (ev.count > 0)
            pushLog(`⚡ ${ev.count} conflict(s) detected — dual annotation enabled`);
          else
            pushLog(`✓  no conflicts — findings consistent`);
          break;

        // ── Task 1.2 — iterative refinement ─────────────────────────────
        case "refinement_start":
          refinementSubtopicsRef.current = ev.gaps;
          setRefinementSubtopics(ev.gaps);
          setRefinementStates(Object.fromEntries(ev.gaps.map((g) => [g, STATE.IDLE])));
          pushLog(`↺  refinement: re-delegating for ${ev.gaps.length} gap(s)`);
          break;

        case "refinement_done":
          pushLog(`✓  refinement done — pipeline re-synthesised with gap coverage`);
          break;

        case "agent_done":
          recordDone(nodeKey(ev));
          if (ev.agent === "coordinator") {
            if (ev.step === "coverage") setCoverageState(STATE.DONE);
            else                        setCoordState(STATE.DONE);
          }
          if (ev.agent === "analysis")  setAnalysisState(STATE.DONE);
          if (ev.agent === "synthesis") setSynthState(STATE.DONE);
          if (ev.agent === "search") {
            const isRef = refinementSubtopicsRef.current.includes(ev.subtopic);
            const nextState = ev.failed ? STATE.FAILED : STATE.DONE;
            if (isRef) setRefinementStates((s) => ({ ...s, [ev.subtopic]: nextState }));
            else        setSearchStates((s) => ({ ...s, [ev.subtopic]: nextState }));
          }
          break;

        case "coverage":
          setCoverage(ev.gaps);
          pushLog(`✓ coverage: ${ev.gaps.length ? ev.gaps.join(", ") : "no gaps"}`);
          break;

        case "report":
          setReport(ev.report);
          break;

        case "run_done":
          if (ev.coverage) setCoverage(ev.coverage);
          setRunning(false);
          es.close();
          break;

        case "error":
          setError(ev.message);
          setRunning(false);
          es.close();
          break;

        default:
          break;
      }
    };

    es.addEventListener("end", () => { setRunning(false); es.close(); });
    es.onerror = () => {
      setError("Lost connection to the agent server. Is it running on :8787 with ANTHROPIC_API_KEY set?");
      setRunning(false);
      es.close();
    };
  }, [topic, mode, reset]);

  // ── Tree geometry ──────────────────────────────────────────────────────
  const W             = 720;
  const coordX        = W / 2;
  const coordY        = 40;
  const searchY       = 200;
  const analysisY     = 330;
  const synthY        = 430;
  const coverageY     = 524;
  const refSearchY    = 640;
  const refSynthY     = 760;
  const hasRefinement = refinementSubtopics.length > 0;
  const svgH = mode === "production"
    ? (hasRefinement ? 830 : 590)
    : 500;

  const n      = subtopics.length || (mode === "naive" ? 3 : 4);
  const boxW   = 130, gap = 16;
  const totalW = n * boxW + (n - 1) * gap;
  const startX = (W - totalW) / 2;

  const rn      = refinementSubtopics.length || 2;
  const rtotalW = rn * boxW + (rn - 1) * gap;
  const rstartX = (W - rtotalW) / 2;

  const stateOpacity = (s) => (s === STATE.IDLE ? 0.25 : 1);
  const selectNode   = (id) => setSelectedNode((prev) => (prev === id ? null : id));

  // Derive loop iteration count for synthesis badge
  const loopCount = loopTicks.filter((t) => t.stop_reason === "end_turn").length > 0
    ? loopTicks.filter((t) => t.stop_reason !== null).length
    : loopTicks.filter((t) => t.stop_reason === "tool_use").length > 0
      ? loopTicks.filter((t) => t.stop_reason !== null).length
      : null;

  return (
    <div style={S.page}>
      <div style={S.wrap}>
        <div style={S.eyebrow}>CCA-F · Scenario 3 · Multi-Agent Research</div>
        <h1 style={S.h1}>Live delegation tree</h1>
        <p style={S.sub}>
          A real coordinator delegates to real subagents. The tree animates from actual execution.{" "}
          <span style={{ color: "#6b7186" }}>Click any completed node to inspect its payload.</span>
        </p>

        {/* Mode toggle */}
        <div style={S.controls}>
          <div style={S.seg}>
            {["production", "naive"].map((m) => (
              <button key={m} onClick={() => { setMode(m); reset(); }}
                style={{ ...S.segBtn, ...(mode === m ? S.segOn : {}), ...(mode === m && m === "production" ? S.segProd : {}), ...(mode === m && m === "naive" ? S.segNaive : {}) }}>
                {m === "production" ? "Production-ready" : "Naive"}
              </button>
            ))}
          </div>
        </div>

        {/* Topic input */}
        <div style={S.row}>
          <input style={S.input} value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Type any research topic…" disabled={running} />
          <button style={S.run} onClick={run} disabled={running || !topic.trim()}>
            {running ? "Running…" : "Run research"}
          </button>
          <button style={S.ghost} onClick={reset} disabled={running}>Reset</button>
        </div>

        {error && <div style={S.error}>{error}</div>}

        {/* ── Task 1.3 / 2.3 — Agent definitions panel ────────────────── */}
        {/* Always visible — teaches allowedTools before the run starts   */}
        <AgentDefsPanel defs={agentDefs} mode={mode} />

        {/* ── THE TREE ──────────────────────────────────────────────────── */}
        <svg viewBox={`0 0 ${W} ${svgH}`} style={{ width: "100%", marginTop: 8 }}>
          <defs>
            <marker id="arw" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M2 1L8 5L2 9" fill="none" stroke={COLORS.line} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </marker>
            <marker id="arw-ref" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M2 1L8 5L2 9" fill="none" stroke={COLORS.refinement} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </marker>
          </defs>

          {/* Edges: coordinator → each search subagent */}
          {subtopics.map((s, i) => {
            const x  = startX + i * (boxW + gap) + boxW / 2;
            const st = searchStates[s] || STATE.IDLE;
            return (
              <line key={`e${i}`} x1={coordX} y1={coordY + 46} x2={x} y2={searchY}
                stroke={COLORS.line} strokeWidth="1.5" markerEnd="url(#arw)"
                opacity={st === STATE.IDLE ? 0.15 : 0.6}
                style={{ transition: "opacity .4s" }} />
            );
          })}

          {/* Edge label: what coordinator sends to search agents */}
          {subtopics.length > 0 && (
            <text x={coordX} y={Math.round((coordY + 46 + searchY) / 2)}
              textAnchor="middle" dominantBaseline="central"
              fill="#4a5268" fontSize="9.5" fontFamily="ui-monospace,monospace"
              style={{ pointerEvents: "none" }}>
              {mode === "production" ? "topic · subtopic" : "subtopic only"}
            </text>
          )}

          {/* Coordinator node — shows subagentPlan complexity as subtitle */}
          <Node x={coordX - 95} y={coordY} w={190} h={46} color={COLORS.coordinator}
            title="Coordinator"
            sub={subagentPlan ? `${subagentPlan.complexity} plan · decompose · audit` : "decompose · delegate · audit"}
            opacity={stateOpacity(coordState)} active={coordState === STATE.ACTIVE}
            selected={selectedNode === "coordinator"} clickable={coordState === STATE.DONE}
            duration={durations["coordinator"]}
            onClick={() => selectNode("coordinator")} />

          {/* Search subagents */}
          {subtopics.map((s, i) => {
            const x   = startX + i * (boxW + gap);
            const st  = searchStates[s] || STATE.IDLE;
            const f   = findings[s];
            const nk  = `search:${s}`;
            const isFailed = st === STATE.FAILED;
            return (
              <Node key={`s${i}`} x={x} y={searchY} w={boxW} h={54}
                color={isFailed ? COLORS.fail : COLORS.search}
                title={isFailed ? "Search ✗" : "Search"}
                sub={s.length > 18 ? s.slice(0, 17) + "…" : s}
                opacity={stateOpacity(st)} active={st === STATE.ACTIVE}
                badge={f && !isFailed ? "✓" : null}
                selected={selectedNode === nk} clickable={st === STATE.DONE || st === STATE.FAILED}
                duration={durations[nk]}
                onClick={() => selectNode(nk)} />
            );
          })}

          {/* Edge: search → analysis */}
          <line x1={coordX} y1={searchY + 54} x2={coordX} y2={analysisY}
            stroke={COLORS.line} strokeWidth="1.5" markerEnd="url(#arw)"
            opacity={analysisState === STATE.IDLE ? 0.15 : 0.6}
            style={{ transition: "opacity .4s" }} />
          <text x={coordX + 8} y={Math.round((searchY + 54 + analysisY) / 2)}
            dominantBaseline="central"
            fill="#4a5268" fontSize="9.5" fontFamily="ui-monospace,monospace"
            style={{ pointerEvents: "none" }}>
            {mode === "production"
              ? (conflicts && conflicts.length > 0 ? `claim·source·date ×${n} ⚡contested` : `claim · source · date ×${n}`)
              : `prose blob ×${n}`}
          </text>

          {/* Analysis */}
          <Node x={coordX - 95} y={analysisY} w={190} h={46} color={COLORS.analysis}
            title="Analysis"
            sub={mode === "production" ? "preserve provenance" : "flatten to prose"}
            opacity={stateOpacity(analysisState)} active={analysisState === STATE.ACTIVE}
            selected={selectedNode === "analysis"} clickable={analysisState === STATE.DONE}
            duration={durations["analysis"]}
            onClick={() => selectNode("analysis")} />

          {/* Edge: analysis → synthesis */}
          <line x1={coordX} y1={analysisY + 46} x2={coordX} y2={synthY}
            stroke={COLORS.line} strokeWidth="1.5" markerEnd="url(#arw)"
            opacity={synthState === STATE.IDLE ? 0.15 : 0.6}
            style={{ transition: "opacity .4s" }} />
          <text x={coordX + 8} y={Math.round((analysisY + 46 + synthY) / 2)}
            dominantBaseline="central"
            fill="#4a5268" fontSize="9.5" fontFamily="ui-monospace,monospace"
            style={{ pointerEvents: "none" }}>
            {mode === "production" ? "structured findings" : "flattened text"}
          </text>

          {/* Synthesis — shows loop iteration count in production */}
          <Node x={coordX - 95} y={synthY} w={190} h={46} color={COLORS.synthesis}
            title="Synthesis"
            sub={mode === "production"
              ? (loopCount ? `agentic loop · ${loopCount} iter` : "agentic loop · verify_fact")
              : "merge · (no sources)"}
            opacity={stateOpacity(synthState)} active={synthState === STATE.ACTIVE}
            selected={selectedNode === "synthesis"} clickable={synthState === STATE.DONE}
            duration={durations["synthesis"]}
            onClick={() => selectNode("synthesis")} />

          {/* Coverage check + refinement — production only */}
          {mode === "production" && (
            <>
              <line x1={coordX} y1={synthY + 46} x2={coordX} y2={coverageY}
                stroke={COLORS.line} strokeWidth="1.5" markerEnd="url(#arw)"
                opacity={coverageState === STATE.IDLE ? 0.15 : 0.6}
                style={{ transition: "opacity .4s" }} />
              <text x={coordX + 8} y={Math.round((synthY + 46 + coverageY) / 2)}
                dominantBaseline="central"
                fill="#4a5268" fontSize="9.5" fontFamily="ui-monospace,monospace"
                style={{ pointerEvents: "none" }}>
                topic · subtopics researched
              </text>
              <Node x={coordX - 95} y={coverageY} w={190} h={46} color={COLORS.coordinator}
                title="Coverage Check" sub="audit gaps"
                opacity={stateOpacity(coverageState)} active={coverageState === STATE.ACTIVE}
                selected={selectedNode === "coverage"} clickable={coverageState === STATE.DONE}
                duration={durations["coverage"]}
                onClick={() => selectNode("coverage")} />

              {/* ── Iterative refinement pass ─────────────────────────── */}
              {hasRefinement && (
                <>
                  {/* Edges: coverage → each refinement search agent */}
                  {refinementSubtopics.map((s, i) => {
                    const x  = rstartX + i * (boxW + gap) + boxW / 2;
                    const st = refinementStates[s] || STATE.IDLE;
                    return (
                      <line key={`re${i}`}
                        x1={coordX} y1={coverageY + 46} x2={x} y2={refSearchY}
                        stroke={COLORS.refinement} strokeWidth="1.5" strokeDasharray="5,3"
                        markerEnd="url(#arw-ref)"
                        opacity={st === STATE.IDLE ? 0.15 : 0.7}
                        style={{ transition: "opacity .4s" }} />
                    );
                  })}

                  <text x={coordX} y={Math.round((coverageY + 46 + refSearchY) / 2)}
                    textAnchor="middle" dominantBaseline="central"
                    fill={COLORS.refinement} fontSize="9.5" fontFamily="ui-monospace,monospace"
                    fontStyle="italic" style={{ pointerEvents: "none" }}>
                    re-delegate · gap subtopics
                  </text>

                  {/* Refinement search nodes */}
                  {refinementSubtopics.map((s, i) => {
                    const x  = rstartX + i * (boxW + gap);
                    const st = refinementStates[s] || STATE.IDLE;
                    const nk = `search:${s}`;
                    return (
                      <Node key={`rs${i}`} x={x} y={refSearchY} w={boxW} h={54}
                        color={COLORS.refinement}
                        title="Search ↺" sub={s.length > 18 ? s.slice(0, 17) + "…" : s}
                        opacity={stateOpacity(st)} active={st === STATE.ACTIVE}
                        badge={st === STATE.DONE ? "✓" : null}
                        selected={selectedNode === nk} clickable={st === STATE.DONE}
                        duration={durations[nk]}
                        onClick={() => selectNode(nk)} />
                    );
                  })}

                  {/* Edge: refinement search → re-synthesis */}
                  <line x1={coordX} y1={refSearchY + 54} x2={coordX} y2={refSynthY}
                    stroke={COLORS.refinement} strokeWidth="1.5" strokeDasharray="5,3"
                    markerEnd="url(#arw-ref)"
                    opacity={0.7} style={{ transition: "opacity .4s" }} />
                  <text x={coordX + 8} y={Math.round((refSearchY + 54 + refSynthY) / 2)}
                    dominantBaseline="central"
                    fill={COLORS.refinement} fontSize="9.5" fontFamily="ui-monospace,monospace"
                    fontStyle="italic" style={{ pointerEvents: "none" }}>
                    re-analyse · re-synthesise
                  </text>

                  {/* Re-synthesis node */}
                  <Node x={coordX - 95} y={refSynthY} w={190} h={46} color={COLORS.refinement}
                    title="Re-Synthesis" sub="iterative refinement ✓"
                    opacity={synthState === STATE.DONE ? 1 : 0.4} active={false}
                    selected={false} clickable={false} />
                </>
              )}
            </>
          )}
        </svg>

        {/* ── Live narration strip ────────────────────────────────────── */}
        {narration && (
          <div style={{ ...S.narration, ...(mode === "naive" ? S.narrationNaive : {}) }}>
            <span style={S.narrationRef}>{narration.ref}</span>
            <span style={S.narrationText}>{narration.text}</span>
          </div>
        )}

        {/* ── Partial results warning ─────────────────────────────────── */}
        {partialResults && (
          <div style={S.partialWarn}>
            <strong>Task 5.3 / Q8 — Structured error propagation:</strong> {partialResults.failed} search agent(s) failed and returned{" "}
            <code style={S.code}>{`{failureType, attemptedQuery, isRetryable}`}</code>.
            Coordinator proceeds with {partialResults.succeeded} of {partialResults.succeeded + partialResults.failed} results.
          </div>
        )}

        {/* ── Payload inspector ───────────────────────────────────────── */}
        {selectedNode && (
          <PayloadInspector
            nodeId={selectedNode}
            topic={topic}
            subtopics={subtopics}
            findings={findings}
            analysedData={analysedData}
            report={report}
            coverage={coverage}
            mode={mode}
            loopTicks={loopTicks}
            synthToolCalls={synthToolCalls}
            searchErrors={searchErrors}
            onClose={() => setSelectedNode(null)}
          />
        )}

        {/* ── Live event log ──────────────────────────────────────────── */}
        {log.length > 0 && (
          <div style={S.logBox}>
            {log.map((l, i) => <div key={i} style={S.logLine}>{l}</div>)}
          </div>
        )}

        {/* ── Final report ────────────────────────────────────────────── */}
        {report && (
          <div style={{ ...S.reportCard, borderColor: mode === "production" ? COLORS.synthesis : COLORS.fail }}>
            <div style={S.reportHead}>Report · {mode === "production" ? "production" : "naive"}</div>
            <p style={S.reportSummary}>{report.summary}</p>

            {/* Task 5.6: conflict callout */}
            {conflicts && conflicts.length > 0 && (
              <div style={S.conflictNote}>
                <strong>Task 5.6 — Contested findings:</strong> {conflicts.length} conflicting claim(s) detected.
                Both views have been annotated in the report with their respective sources.
                The coordinator does not arbitrarily resolve disagreements between sources.
              </div>
            )}

            {mode === "production" ? (
              report.citations && report.citations.length > 0 && (
                <div>
                  <div style={S.citHead}>Citations preserved</div>
                  {report.citations.map((c, i) => (
                    <div key={i} style={{ ...S.cit, ...(c.contested ? S.citContested : {}) }}>
                      <span>{c.claim}{c.contested && <span style={S.contestedBadge}> ⚡ contested</span>}</span>
                      <span style={S.citSrc}>{c.source} · {c.date}</span>
                    </div>
                  ))}
                </div>
              )
            ) : (
              <div style={S.noCit}>No citations survived synthesis — claims are unattributable.</div>
            )}
          </div>
        )}

        {/* ── Verdict ─────────────────────────────────────────────────── */}
        {report && (
          <div style={{ ...S.verdict, ...(mode === "production" ? S.vGood : S.vBad) }}>
            {mode === "production" ? (
              <>
                <strong>Complete and attributable.</strong> Dynamic planning, broad decomposition,
                parallel search, agentic loop synthesis (verify_fact), conflict detection, coverage
                audit{hasRefinement ? ", iterative refinement" : ""}.
                {coverage && coverage.length === 0 && " No coverage gaps found."}
                {coverage && coverage.length > 0 && ` Gaps found and closed via re-delegation: ${coverage.join(", ")}.`}
              </>
            ) : (
              <>
                <strong>Looks finished — isn't.</strong> Narrow decomposition, serial search,
                context assumed not passed, sources dropped in analysis, no agentic loop, no
                verification. Every subagent "succeeded" — the failure is upstream. (Exam Q7 / Tasks 1.2 / 1.3 / 5.6)
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Agent Definitions Panel (Task 1.3 / 2.3) ─────────────────────────────
// Always visible — explains allowedTools before any run starts.
function AgentDefsPanel({ defs, mode }) {
  const defaultDefs = {
    coordinator: { name: "coordinator",        allowedTools: ["Task"],         role: "Orchestrate: plan → decompose → delegate → audit → re-delegate" },
    search:      { name: "search-subagent",    allowedTools: ["web_search"],   role: "Retrieve: fetch structured fact for assigned subtopic" },
    analysis:    { name: "analysis-subagent",  allowedTools: [],               role: "Structure: preserve claim→source→date, flag contested findings" },
    synthesis:   { name: "synthesis-subagent", allowedTools: ["verify_fact"],  role: "Merge: combine structured findings into a cited report" },
  };
  const show = defs || defaultDefs;

  const toolColor = {
    "Task":        "#BA7517",
    "web_search":  "#378ADD",
    "verify_fact": "#1D9E75",
  };

  return (
    <div style={S.defsPanel}>
      <div style={S.defsPanelTitle}>
        <span style={S.defsRef}>Task 1.3 / 2.3</span>
        Agent Definitions — scoped tool access
        {mode === "naive" && <span style={S.defsNaiveNote}> (in naive mode these constraints are ignored)</span>}
      </div>
      <div style={S.defsGrid}>
        {Object.entries(show).map(([key, def]) => (
          <div key={key} style={S.defCard}>
            <div style={S.defName}>{def.name}</div>
            <div style={S.defToolRow}>
              {def.allowedTools.length === 0
                ? <span style={S.toolChipEmpty}>no tools</span>
                : def.allowedTools.map((t) => (
                    <span key={t} style={{ ...S.toolChip, background: `${toolColor[t] ?? "#4a5268"}22`, color: toolColor[t] ?? "#9aa0b4", borderColor: toolColor[t] ?? "#4a5268" }}>
                      {t}
                    </span>
                  ))
              }
            </div>
            <div style={S.defRole}>{def.role}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Payload Inspector ─────────────────────────────────────────────────────
function PayloadInspector({ nodeId, topic, subtopics, findings, analysedData, report, coverage, mode, loopTicks, synthToolCalls, searchErrors, onClose }) {
  let label, input, output;

  if (nodeId === "coordinator") {
    label  = "Coordinator · decompose";
    input  = { topic };
    output = subtopics;
  } else if (nodeId.startsWith("search:")) {
    const subtopic = nodeId.slice(7);
    label  = `Search · ${subtopic}`;
    input  = mode === "production" ? { overall_topic: topic, subtopic } : { subtopic };
    output = searchErrors[subtopic] ? { ERROR: searchErrors[subtopic] } : (findings[subtopic] ?? null);
  } else if (nodeId === "analysis") {
    label  = "Analysis";
    input  = Object.entries(findings).map(([s, f]) => ({ subtopic: s, ...f }));
    output = analysedData;
  } else if (nodeId === "synthesis") {
    label  = "Synthesis";
    input  = analysedData;
    output = report;
  } else if (nodeId === "coverage") {
    label  = "Coverage Check";
    input  = { topic, subtopics_researched: subtopics };
    output = { gaps: coverage ?? [] };
  }

  const showLoop = nodeId === "synthesis" && mode === "production" && loopTicks.length > 0;

  return (
    <div style={S.payload}>
      <div style={S.payloadHeader}>
        <span style={S.payloadLabel}>{label}</span>
        <span style={S.payloadHint}>message payload</span>
        <button style={S.payloadClose} onClick={onClose}>×</button>
      </div>
      <div style={S.payloadCols}>
        <div style={S.payloadCol}>
          <div style={S.payloadColHead}>→ Input</div>
          <pre style={S.payloadPre}>{JSON.stringify(input, null, 2)}</pre>
        </div>
        <div style={S.payloadDivider} />
        <div style={S.payloadCol}>
          <div style={S.payloadColHead}>← Output</div>
          <pre style={S.payloadPre}>{JSON.stringify(output, null, 2)}</pre>
        </div>
      </div>

      {/* Agentic loop trace — synthesis only, production only */}
      {showLoop && (
        <div style={S.loopTrace}>
          <div style={S.loopTraceHead}>Task 1.1 — Agentic loop trace (stop_reason per iteration)</div>
          {loopTicks.filter((t) => t.stop_reason !== null).map((t, i) => (
            <div key={i} style={S.loopRow}>
              <span style={S.loopIter}>i={t.iteration}</span>
              <span style={{ ...S.loopReason, color: t.stop_reason === "tool_use" ? "#60a5fa" : "#34d399" }}>
                stop_reason = "{t.stop_reason}"
              </span>
            </div>
          ))}
          {synthToolCalls.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <div style={S.loopTraceHead}>Task 2.3 — verify_fact calls</div>
              {synthToolCalls.map((tc, i) => (
                <div key={i} style={S.toolCallRow}>
                  {tc.type === "call"
                    ? <span style={S.toolCallIn}>→ verify_fact({JSON.stringify(tc.input)})</span>
                    : <span style={S.toolCallOut}>← {JSON.stringify(tc.result)}</span>
                  }
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Tree node ─────────────────────────────────────────────────────────────
function Node({ x, y, w, h, color, title, sub, opacity, active, badge, selected, clickable, duration, onClick }) {
  const ms = elapsedLabel(duration);
  return (
    <g opacity={opacity} style={{ transition: "opacity .4s", cursor: clickable ? "pointer" : "default" }}
      onClick={clickable ? onClick : undefined}>
      <rect x={x} y={y} width={w} height={h} rx="8" fill={color}
        stroke={selected ? "#ffffff" : color}
        strokeWidth={selected ? 2.5 : (active ? 3 : 0.5)}
        style={{ transition: "stroke-width .3s, stroke .2s" }} />
      {active && (
        <rect x={x - 3} y={y - 3} width={w + 6} height={h + 6} rx="10" fill="none"
          stroke={color} strokeWidth="1.5" opacity="0.4" />
      )}
      {selected && (
        <rect x={x - 5} y={y - 5} width={w + 10} height={h + 10} rx="12" fill="none"
          stroke="#ffffff" strokeWidth="1" opacity="0.25" />
      )}
      <text x={x + w / 2} y={y + h / 2 - 7} textAnchor="middle" dominantBaseline="central"
        fill="#fff" fontSize="13" fontWeight="600" fontFamily="system-ui,sans-serif">{title}</text>
      <text x={x + w / 2} y={y + h / 2 + 9} textAnchor="middle" dominantBaseline="central"
        fill="rgba(255,255,255,.85)" fontSize="10.5" fontFamily="system-ui,sans-serif">{sub}</text>
      {badge && (
        <text x={x + w - 12} y={y + 13} textAnchor="middle"
          fill="#fff" fontSize="12" fontWeight="700">{badge}</text>
      )}
      {ms && (
        <text x={x + 6} y={y + 10} textAnchor="start"
          fill="rgba(255,255,255,.55)" fontSize="8.5" fontFamily="ui-monospace,monospace"
          fontStyle="italic">
          {ms}
        </text>
      )}
    </g>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────
const S = {
  page:     { minHeight: "100vh", background: "#0f1117", color: "#e8eaf0", fontFamily: "system-ui,-apple-system,sans-serif", padding: "32px 16px" },
  wrap:     { maxWidth: 780, margin: "0 auto" },
  eyebrow:  { fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", color: "#6b7186", fontWeight: 600 },
  h1:       { fontSize: 30, margin: "10px 0 8px", fontWeight: 700, letterSpacing: "-.02em" },
  sub:      { color: "#9aa0b4", fontSize: 14, lineHeight: 1.5, margin: 0, maxWidth: "62ch" },
  controls: { marginTop: 22 },
  seg:      { display: "inline-flex", background: "#161922", border: "1px solid #272c3a", borderRadius: 10, padding: 4 },
  segBtn:   { border: 0, background: "transparent", color: "#9aa0b4", font: "inherit", fontSize: 13, fontWeight: 600, padding: "8px 16px", borderRadius: 7, cursor: "pointer" },
  segOn:    { background: "#1c2030" },
  segProd:  { color: "#34d399", boxShadow: "inset 0 0 0 1px #34d399" },
  segNaive: { color: "#f87171", boxShadow: "inset 0 0 0 1px #f87171" },
  row:      { display: "flex", gap: 10, marginTop: 14, flexWrap: "wrap" },
  input:    { flex: 1, minWidth: 240, background: "#161922", border: "1px solid #272c3a", borderRadius: 9, color: "#e8eaf0", font: "inherit", fontSize: 14, padding: "10px 14px" },
  run:      { border: 0, background: "#e8eaf0", color: "#0d0f15", font: "inherit", fontWeight: 700, fontSize: 13, padding: "10px 20px", borderRadius: 9, cursor: "pointer" },
  ghost:    { background: "transparent", border: "1px solid #272c3a", color: "#9aa0b4", font: "inherit", fontSize: 13, fontWeight: 600, padding: "10px 14px", borderRadius: 9, cursor: "pointer" },
  error:    { marginTop: 14, background: "rgba(248,113,113,.1)", border: "1px solid rgba(248,113,113,.4)", color: "#f87171", borderRadius: 9, padding: "12px 14px", fontSize: 13, lineHeight: 1.5 },

  // Agent definitions panel
  defsPanel:      { marginTop: 18, background: "#12141c", border: "1px solid #1e2232", borderRadius: 10, padding: "12px 14px" },
  defsPanelTitle: { fontSize: 11, color: "#6b7186", fontWeight: 600, marginBottom: 10, display: "flex", alignItems: "center", gap: 8 },
  defsRef:        { fontSize: 9, letterSpacing: ".12em", textTransform: "uppercase", fontWeight: 700, color: "#BA7517", fontFamily: "ui-monospace,monospace", background: "rgba(186,117,23,.12)", border: "1px solid rgba(186,117,23,.3)", borderRadius: 4, padding: "2px 5px" },
  defsNaiveNote:  { color: "#f87171", fontSize: 10 },
  defsGrid:       { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 8 },
  defCard:        { background: "#1a1d2a", borderRadius: 8, padding: "8px 10px" },
  defName:        { fontSize: 11, fontWeight: 700, color: "#e8eaf0", fontFamily: "ui-monospace,monospace", marginBottom: 6 },
  defToolRow:     { display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 5 },
  toolChip:       { fontSize: 10, fontFamily: "ui-monospace,monospace", border: "1px solid", borderRadius: 4, padding: "1px 5px" },
  toolChipEmpty:  { fontSize: 10, fontFamily: "ui-monospace,monospace", color: "#4a5268", fontStyle: "italic" },
  defRole:        { fontSize: 10, color: "#6b7186", lineHeight: 1.4 },

  // Narration strip
  narration:      { marginTop: 10, display: "flex", alignItems: "baseline", gap: 10, background: "rgba(55,138,221,.08)", border: "1px solid rgba(55,138,221,.25)", borderRadius: 9, padding: "10px 14px", fontSize: 13, lineHeight: 1.55 },
  narrationNaive: { background: "rgba(226,75,74,.08)", border: "1px solid rgba(226,75,74,.25)" },
  narrationRef:   { fontSize: 10, letterSpacing: ".1em", textTransform: "uppercase", fontWeight: 700, color: "#378ADD", flexShrink: 0, fontFamily: "ui-monospace,monospace" },
  narrationText:  { color: "#c5cae0" },

  // Partial results warning
  partialWarn: { marginTop: 10, background: "rgba(248,113,113,.08)", border: "1px solid rgba(248,113,113,.3)", borderRadius: 9, padding: "10px 14px", fontSize: 13, color: "#fca5a5", lineHeight: 1.55 },
  code:        { fontFamily: "ui-monospace,monospace", fontSize: 11, background: "rgba(255,255,255,.06)", borderRadius: 3, padding: "1px 4px" },

  // Payload inspector
  payload:        { marginTop: 12, background: "#12141c", border: "1px solid #2a2f42", borderRadius: 10, overflow: "hidden" },
  payloadHeader:  { display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: "1px solid #2a2f42", background: "#161922" },
  payloadLabel:   { fontSize: 13, fontWeight: 700, color: "#e8eaf0", flex: 1 },
  payloadHint:    { fontSize: 10, letterSpacing: ".12em", textTransform: "uppercase", color: "#4a5268", fontWeight: 600 },
  payloadClose:   { background: "transparent", border: 0, color: "#6b7186", fontSize: 20, cursor: "pointer", lineHeight: 1, padding: "0 2px" },
  payloadCols:    { display: "flex", minHeight: 140, maxHeight: 280 },
  payloadCol:     { flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", minWidth: 0 },
  payloadColHead: { fontSize: 10, letterSpacing: ".1em", textTransform: "uppercase", color: "#4a5268", fontWeight: 700, padding: "8px 14px 4px", borderBottom: "1px solid #1e2130", flexShrink: 0 },
  payloadPre:     { margin: 0, padding: "10px 14px", fontFamily: "ui-monospace,monospace", fontSize: 11.5, color: "#9aa0b4", lineHeight: 1.55, overflowY: "auto", overflowX: "auto", flex: 1, whiteSpace: "pre-wrap", wordBreak: "break-word" },
  payloadDivider: { width: 1, background: "#2a2f42", flexShrink: 0 },

  // Agentic loop trace
  loopTrace:      { borderTop: "1px solid #2a2f42", padding: "10px 14px", background: "#0f1117" },
  loopTraceHead:  { fontSize: 10, letterSpacing: ".1em", textTransform: "uppercase", color: "#4a5268", fontWeight: 700, marginBottom: 6 },
  loopRow:        { display: "flex", alignItems: "center", gap: 10, padding: "3px 0", fontFamily: "ui-monospace,monospace", fontSize: 12 },
  loopIter:       { color: "#6b7186", minWidth: 28 },
  loopReason:     { fontWeight: 600 },
  toolCallRow:    { padding: "3px 0", fontFamily: "ui-monospace,monospace", fontSize: 11 },
  toolCallIn:     { color: "#60a5fa" },
  toolCallOut:    { color: "#34d399" },

  // Log
  logBox:  { marginTop: 12, background: "#12141c", border: "1px solid #272c3a", borderRadius: 9, padding: "12px 14px", fontFamily: "ui-monospace,monospace", fontSize: 12, color: "#9aa0b4", maxHeight: 180, overflowY: "auto" },
  logLine: { padding: "2px 0" },

  // Report
  reportCard:      { marginTop: 16, background: "#161922", border: "1px solid", borderRadius: 12, padding: "16px 18px" },
  reportHead:      { fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", color: "#6b7186", fontWeight: 700, marginBottom: 10 },
  reportSummary:   { fontSize: 14, lineHeight: 1.6, margin: "0 0 12px" },
  conflictNote:    { background: "rgba(200,109,212,.08)", border: "1px solid rgba(200,109,212,.3)", borderRadius: 8, padding: "10px 12px", fontSize: 13, color: "#e5a0ee", marginBottom: 12 },
  citHead:         { fontSize: 11, letterSpacing: ".1em", textTransform: "uppercase", color: "#6b7186", fontWeight: 700, marginBottom: 8 },
  cit:             { display: "flex", flexDirection: "column", gap: 2, padding: "6px 0", borderTop: "1px solid #21252f", fontSize: 13 },
  citContested:    { background: "rgba(200,109,212,.06)", borderRadius: 4, padding: "4px 6px" },
  contestedBadge:  { fontSize: 11, color: "#c86dd4", fontWeight: 600 },
  citSrc:          { fontFamily: "ui-monospace,monospace", fontSize: 11, color: "#34d399" },
  noCit:           { fontSize: 13, color: "#f87171", background: "rgba(248,113,113,.08)", borderRadius: 8, padding: "10px 12px" },
  verdict:         { marginTop: 14, borderRadius: 12, padding: "12px 14px", fontSize: 13, lineHeight: 1.6 },
  vGood:           { background: "rgba(52,211,153,.08)", border: "1px solid rgba(52,211,153,.3)", color: "#a7f3d0" },
  vBad:            { background: "rgba(248,113,113,.08)", border: "1px solid rgba(248,113,113,.3)", color: "#fca5a5" },
};
