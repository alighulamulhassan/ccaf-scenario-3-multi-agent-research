import React, { useState, useRef, useCallback } from "react";

const COLORS = {
  coordinator: "#BA7517",
  search:      "#378ADD",
  analysis:    "#7F77DD",
  synthesis:   "#1D9E75",
  fail:        "#E24B4A",
  line:        "#9a9a9a",
};

const STATE = { IDLE: "idle", ACTIVE: "active", DONE: "done" };

// Plain-English narration for each key pipeline event — shown in the live
// strip below the tree. Keeps the CCA-F exam reference front and centre for
// a teaching audience.
function pickNarration(ev, mode) {
  const prod = mode === "production";
  switch (ev.type) {
    case "run_start":
      return prod
        ? { text: "Pipeline starting. Watch for: broad decomposition, parallel spawning, structured provenance, and a coverage audit at the end.", ref: "Domain 1 + 5" }
        : { text: "Naive mode: same code, every good practice OFF. Every subagent will 'succeed' — watch for where the failure actually lives.", ref: "Exam Q7 setup" };

    case "decomposed":
      return prod
        ? { text: `Coordinator → ${ev.subtopics.length} broad subtopics with an explicit breadth guard. The #1 silent failure (Exam Q7): decompose too narrowly here and every downstream agent succeeds on the wrong scope.`, ref: "Task 1.2" }
        : { text: `Only ${ev.subtopics.length} subtopics, lazy instruction. Whole domains silently unresearched. No error. No warning. This failure is completely invisible until you read the final report.`, ref: "Task 1.2 ⚠" };

    case "agent_start":
      if (ev.agent === "search")
        return prod
          ? { text: "Subagents spawned simultaneously (Promise.all). Latency = slowest agent, not the sum. Real equivalent of emitting multiple Task tool calls in a single turn.", ref: "Task 1.3" }
          : { text: "Subagents running one at a time in a for loop. Each waits for the previous to finish. Same work — avoidably multiplied latency. And each gets no overall topic context.", ref: "Task 1.3 ⚠" };
      if (ev.agent === "analysis")
        return prod
          ? { text: "Analysis preserves claim→source→date mapping intact. No model call needed — structure was already right from the search step. In naive mode this step destroys all sources.", ref: "Task 5.1" }
          : { text: "Analysis flattening all findings into one string. Sources are destroyed here. After this point synthesis literally cannot attribute anything, even if it tries.", ref: "Task 5.6 ⚠" };
      if (ev.agent === "synthesis")
        return prod
          ? { text: "All structured findings passed directly into the synthesis prompt. Subagents have isolated context — they only know what you hand them explicitly.", ref: "Task 1.3" }
          : { text: "Synthesis receives a prose blob and a vague 'use the earlier findings' instruction — which aren't actually in its context. Best-effort prose. 0 citations.", ref: "Task 1.3 ⚠" };
      if (ev.agent === "coordinator" && ev.step === "coverage")
        return { text: "Coordinator audits its own decomposition: 'Did I miss any major areas?' This self-check closes the loop and is entirely absent in naive mode.", ref: "Task 1.2" };
      return null;

    case "finding":
      return prod
        ? { text: "Search subagent returned structured JSON: claim + source + date. Provenance is explicit here so it survives analysis and appears in the final citations.", ref: "Task 5.6" }
        : { text: "Prose blob returned — source: null, date: null. The provenance failure originates here, but won't surface until synthesis produces a report with nothing to cite.", ref: "Task 5.6 ⚠" };

    case "run_done":
      return prod
        ? { text: `Pipeline complete. Citations preserved end-to-end: broad decomposition → parallel search → structured provenance → cited synthesis → coverage check.`, ref: "✓ Production" }
        : { text: "0 citations. Every subagent 'succeeded'. The failure was in coordinator design, not execution. This is Exam Q7: the error is upstream, invisible in the subagent results.", ref: "Tasks 1.2 / 1.3 / 5.6 ⚠" };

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

  // Live pipeline state — all populated from real SSE events.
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

  // Timing — tracks when each agent started so we can show duration on nodes.
  const [durations,    setDurations]    = useState({});
  const startTimesRef = useRef({});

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
  }, []);

  const pushLog = (line) => setLog((l) => [...l, line]);

  // Record start time for a node key
  const recordStart = (key) => { startTimesRef.current[key] = Date.now(); };

  // Compute and store duration for a node key
  const recordDone = (key) => {
    const ms = Date.now() - (startTimesRef.current[key] ?? Date.now());
    setDurations((d) => ({ ...d, [key]: ms }));
  };

  // nodeKey convention: "coordinator", "coverage", "analysis", "synthesis",
  //                     "search:<subtopic>"
  const nodeKey = (ev) => {
    if (ev.agent === "search") return `search:${ev.subtopic}`;
    if (ev.agent === "coordinator") return ev.step === "coverage" ? "coverage" : "coordinator";
    return ev.agent; // "analysis", "synthesis"
  };

  // ── Subscribe to the real SSE event stream ──────────────────────────────
  const run = useCallback(() => {
    reset();
    setRunning(true);
    setCoordState(STATE.ACTIVE);

    const url = `/research?topic=${encodeURIComponent(topic)}&mode=${mode}`;
    const es  = new EventSource(url);
    esRef.current = es;

    es.onmessage = (e) => {
      const ev = JSON.parse(e.data);

      // Update narration on key events
      const n = pickNarration(ev, mode);
      if (n) setNarration(n);

      switch (ev.type) {

        case "agent_start":
          recordStart(nodeKey(ev));
          if (ev.agent === "coordinator") {
            if (ev.step === "coverage") setCoverageState(STATE.ACTIVE);
            else                        setCoordState(STATE.ACTIVE);
          }
          if (ev.agent === "analysis")  setAnalysisState(STATE.ACTIVE);
          if (ev.agent === "synthesis") setSynthState(STATE.ACTIVE);
          if (ev.agent === "search")
            setSearchStates((s) => ({ ...s, [ev.subtopic]: STATE.ACTIVE }));
          pushLog(`▶ ${ev.agent}${ev.subtopic ? ` · ${ev.subtopic}` : ""}${ev.step ? ` · ${ev.step}` : ""}`);
          break;

        case "decomposed":
          setSubtopics(ev.subtopics);
          setSearchStates(Object.fromEntries(ev.subtopics.map((s) => [s, STATE.IDLE])));
          pushLog(`⊟ decomposed into ${ev.subtopics.length} subtopics`);
          break;

        case "finding":
          setFindings((f) => ({ ...f, [ev.subtopic]: ev.finding }));
          break;

        case "analysed":
          if (ev.structured !== undefined) setAnalysedData(ev.structured);
          break;

        case "agent_done":
          recordDone(nodeKey(ev));
          if (ev.agent === "coordinator") {
            if (ev.step === "coverage") setCoverageState(STATE.DONE);
            else                        setCoordState(STATE.DONE);
          }
          if (ev.agent === "analysis")  setAnalysisState(STATE.DONE);
          if (ev.agent === "synthesis") setSynthState(STATE.DONE);
          if (ev.agent === "search")
            setSearchStates((s) => ({ ...s, [ev.subtopic]: STATE.DONE }));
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

  // ── Tree geometry ─────────────────────────────────────────────────────────
  const W          = 720;
  const coordX     = W / 2;
  const coordY     = 40;
  const searchY    = 200;
  const analysisY  = 330;
  const synthY     = 430;
  const coverageY  = 524;
  const svgH       = mode === "production" ? 590 : 500;
  const n          = subtopics.length || (mode === "naive" ? 3 : 4);
  const boxW       = 130, gap = 16;
  const totalW     = n * boxW + (n - 1) * gap;
  const startX     = (W - totalW) / 2;

  const stateOpacity = (s) => (s === STATE.IDLE ? 0.25 : 1);
  const selectNode   = (id) => setSelectedNode((prev) => (prev === id ? null : id));

  return (
    <div style={S.page}>
      <div style={S.wrap}>
        <div style={S.eyebrow}>CCA-F · Scenario 3 · Multi-Agent Research</div>
        <h1 style={S.h1}>Live delegation tree</h1>
        <p style={S.sub}>
          A real coordinator delegates to real subagents. The tree animates from actual execution.{" "}
          <span style={{ color: "#6b7186" }}>Click any completed node to inspect its input and output.</span>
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

        {/* ── THE TREE ───────────────────────────────────────────────────── */}
        <svg viewBox={`0 0 ${W} ${svgH}`} style={{ width: "100%", marginTop: 8 }}>
          <defs>
            <marker id="arw" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M2 1L8 5L2 9" fill="none" stroke={COLORS.line} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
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

          {/* Edge label: what the coordinator sends to each search agent */}
          {subtopics.length > 0 && (
            <text x={coordX} y={Math.round((coordY + 46 + searchY) / 2)}
              textAnchor="middle" dominantBaseline="central"
              fill="#4a5268" fontSize="9.5" fontFamily="ui-monospace,monospace"
              style={{ pointerEvents: "none" }}>
              {mode === "production" ? "topic · subtopic" : "subtopic only"}
            </text>
          )}

          {/* Coordinator — decompose */}
          <Node x={coordX - 95} y={coordY} w={190} h={46} color={COLORS.coordinator}
            title="Coordinator" sub="decompose · delegate · audit"
            opacity={stateOpacity(coordState)} active={coordState === STATE.ACTIVE}
            selected={selectedNode === "coordinator"} clickable={coordState === STATE.DONE}
            duration={durations["coordinator"]}
            onClick={() => selectNode("coordinator")} />

          {/* Search subagents */}
          {subtopics.map((s, i) => {
            const x      = startX + i * (boxW + gap);
            const st     = searchStates[s] || STATE.IDLE;
            const f      = findings[s];
            const nk     = `search:${s}`;
            return (
              <Node key={`s${i}`} x={x} y={searchY} w={boxW} h={54} color={COLORS.search}
                title="Search" sub={s.length > 18 ? s.slice(0, 17) + "…" : s}
                opacity={stateOpacity(st)} active={st === STATE.ACTIVE}
                badge={f ? "✓" : null}
                selected={selectedNode === nk} clickable={st === STATE.DONE}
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
            {mode === "production" ? `claim · source · date ×${n}` : `prose blob ×${n}`}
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

          {/* Synthesis */}
          <Node x={coordX - 95} y={synthY} w={190} h={46} color={COLORS.synthesis}
            title="Synthesis"
            sub={mode === "production" ? "merge · cite" : "merge · (no sources)"}
            opacity={stateOpacity(synthState)} active={synthState === STATE.ACTIVE}
            selected={selectedNode === "synthesis"} clickable={synthState === STATE.DONE}
            duration={durations["synthesis"]}
            onClick={() => selectNode("synthesis")} />

          {/* Coverage check node — production only */}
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
            </>
          )}
        </svg>

        {/* ── Live narration strip ──────────────────────────────────────── */}
        {narration && (
          <div style={{ ...S.narration, ...(mode === "naive" ? S.narrationNaive : {}) }}>
            <span style={S.narrationRef}>{narration.ref}</span>
            <span style={S.narrationText}>{narration.text}</span>
          </div>
        )}

        {/* ── Payload inspector (click a node) ─────────────────────────── */}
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
            onClose={() => setSelectedNode(null)}
          />
        )}

        {/* ── Live event log ────────────────────────────────────────────── */}
        {log.length > 0 && (
          <div style={S.logBox}>
            {log.map((l, i) => <div key={i} style={S.logLine}>{l}</div>)}
          </div>
        )}

        {/* ── Final report ──────────────────────────────────────────────── */}
        {report && (
          <div style={{ ...S.reportCard, borderColor: mode === "production" ? COLORS.synthesis : COLORS.fail }}>
            <div style={S.reportHead}>Report · {mode === "production" ? "production" : "naive"}</div>
            <p style={S.reportSummary}>{report.summary}</p>
            {mode === "production" ? (
              report.citations && report.citations.length > 0 && (
                <div>
                  <div style={S.citHead}>Citations preserved</div>
                  {report.citations.map((c, i) => (
                    <div key={i} style={S.cit}>
                      <span>{c.claim}</span>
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

        {/* ── Verdict ───────────────────────────────────────────────────── */}
        {report && (
          <div style={{ ...S.verdict, ...(mode === "production" ? S.vGood : S.vBad) }}>
            {mode === "production" ? (
              <>
                <strong>Complete and attributable.</strong> Broad decomposition, parallel search,
                explicit context passing, provenance preserved end-to-end.
                {coverage && coverage.length === 0 && " Coverage check confirmed no gaps."}
                {coverage && coverage.length > 0 && ` Coverage check flagged gaps: ${coverage.join(", ")} — coordinator can re-delegate.`}
              </>
            ) : (
              <>
                <strong>Looks finished — isn't.</strong> Narrow decomposition, serial search,
                context assumed not passed, sources dropped in synthesis. Every subagent
                "succeeded" — the failure is upstream. (Exam Q7 / Task 1.2 / 1.3 / 5.6)
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Payload Inspector ────────────────────────────────────────────────────────
function PayloadInspector({ nodeId, topic, subtopics, findings, analysedData, report, coverage, mode, onClose }) {
  let label, input, output;

  if (nodeId === "coordinator") {
    label  = "Coordinator · decompose";
    input  = { topic };
    output = subtopics;
  } else if (nodeId.startsWith("search:")) {
    const subtopic = nodeId.slice(7);
    label  = `Search · ${subtopic}`;
    input  = mode === "production" ? { overall_topic: topic, subtopic } : { subtopic };
    output = findings[subtopic] ?? null;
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
    </div>
  );
}

// ── Tree node ────────────────────────────────────────────────────────────────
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
      {/* Timing badge — top-left corner, shown when agent has completed */}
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

// ── Styles ───────────────────────────────────────────────────────────────────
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

  // Narration strip
  narration:      { marginTop: 10, display: "flex", alignItems: "baseline", gap: 10, background: "rgba(55,138,221,.08)", border: "1px solid rgba(55,138,221,.25)", borderRadius: 9, padding: "10px 14px", fontSize: 13, lineHeight: 1.55 },
  narrationNaive: { background: "rgba(226,75,74,.08)", border: "1px solid rgba(226,75,74,.25)" },
  narrationRef:   { fontSize: 10, letterSpacing: ".1em", textTransform: "uppercase", fontWeight: 700, color: "#378ADD", flexShrink: 0, fontFamily: "ui-monospace,monospace" },
  narrationText:  { color: "#c5cae0" },

  // Payload inspector
  payload:        { marginTop: 12, background: "#12141c", border: "1px solid #2a2f42", borderRadius: 10, overflow: "hidden" },
  payloadHeader:  { display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: "1px solid #2a2f42", background: "#161922" },
  payloadLabel:   { fontSize: 13, fontWeight: 700, color: "#e8eaf0", flex: 1 },
  payloadHint:    { fontSize: 10, letterSpacing: ".12em", textTransform: "uppercase", color: "#4a5268", fontWeight: 600 },
  payloadClose:   { background: "transparent", border: 0, color: "#6b7186", fontSize: 20, cursor: "pointer", lineHeight: 1, padding: "0 2px" },
  payloadCols:    { display: "flex", minHeight: 140, maxHeight: 320 },
  payloadCol:     { flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", minWidth: 0 },
  payloadColHead: { fontSize: 10, letterSpacing: ".1em", textTransform: "uppercase", color: "#4a5268", fontWeight: 700, padding: "8px 14px 4px", borderBottom: "1px solid #1e2130", flexShrink: 0 },
  payloadPre:     { margin: 0, padding: "10px 14px", fontFamily: "ui-monospace,monospace", fontSize: 11.5, color: "#9aa0b4", lineHeight: 1.55, overflowY: "auto", overflowX: "auto", flex: 1, whiteSpace: "pre-wrap", wordBreak: "break-word" },
  payloadDivider: { width: 1, background: "#2a2f42", flexShrink: 0 },

  // Log
  logBox:  { marginTop: 12, background: "#12141c", border: "1px solid #272c3a", borderRadius: 9, padding: "12px 14px", fontFamily: "ui-monospace,monospace", fontSize: 12, color: "#9aa0b4", maxHeight: 160, overflowY: "auto" },
  logLine: { padding: "2px 0" },

  // Report
  reportCard:    { marginTop: 16, background: "#161922", border: "1px solid", borderRadius: 12, padding: "16px 18px" },
  reportHead:    { fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", color: "#6b7186", fontWeight: 700, marginBottom: 10 },
  reportSummary: { fontSize: 14, lineHeight: 1.6, margin: "0 0 12px" },
  citHead:       { fontSize: 11, letterSpacing: ".1em", textTransform: "uppercase", color: "#6b7186", fontWeight: 700, marginBottom: 8 },
  cit:           { display: "flex", flexDirection: "column", gap: 2, padding: "6px 0", borderTop: "1px solid #21252f", fontSize: 13 },
  citSrc:        { fontFamily: "ui-monospace,monospace", fontSize: 11, color: "#34d399" },
  noCit:         { fontSize: 13, color: "#f87171", background: "rgba(248,113,113,.08)", borderRadius: 8, padding: "10px 12px" },
  verdict:       { marginTop: 14, borderRadius: 12, padding: "12px 14px", fontSize: 13, lineHeight: 1.6 },
  vGood:         { background: "rgba(52,211,153,.08)", border: "1px solid rgba(52,211,153,.3)", color: "#a7f3d0" },
  vBad:          { background: "rgba(248,113,113,.08)", border: "1px solid rgba(248,113,113,.3)", color: "#fca5a5" },
};
