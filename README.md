# CCA-F Scenario 3 — Live Multi-Agent Research Tree

A **real** coordinator-subagent research system with a **live delegation tree** that
animates from actual agent execution. Built as a teaching artifact for the
**Claude Certified Architect – Foundations (CCA-F)** session on multi-agent orchestration.

Nothing here is faked. The agents make real Anthropic API calls, decompose whatever
topic you type, delegate to subagents, and — in **naive** mode — genuinely fail in the
ways the exam describes.

---

## What it covers (CCA-F exam mapping)

| What you see on screen | Concept | Task statement |
|---|---|---|
| Coordinator breaks topic into subtopics | Decomposition responsibility | **1.2** |
| Search nodes light up all at once vs one at a time | Parallel vs serial spawning | **1.3** |
| `"topic · subtopic"` vs `"subtopic only"` edge labels | Explicit context passing | **1.3** |
| Each search agent has a single job | Scoped subagent roles | **2.3** |
| `claim · source · date` vs `prose blob` edge labels | Structured output / provenance | **5.6** |
| Analysis preserves vs flattens provenance | Trim before it accumulates | **5.1** |
| `try/catch` + `emit({type:"error"})` in agents.js | Structured error propagation | **5.3** |
| Coverage Check node — production only | Coordinator self-audit | **1.2** |

**Core teaching point — Exam Q7:**
> "Every subagent succeeded. The final report has no citations and missed half the topic. What failed?"
>
> Answer: the **coordinator**. Narrow decomposition + no coverage check = silent failure, invisible to every downstream agent.

---

## Prerequisites

- **Node.js 18+** — check with `node --version`
- **Anthropic API key** — get one at console.anthropic.com (costs a few cents per demo run)

---

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Add your API key — create .env at the project root:
echo "ANTHROPIC_API_KEY=sk-ant-..." > .env

# 3. Start both servers together
npm run dev
```

Open **http://localhost:5173** in your browser.

The `npm run dev` command starts:
- **Backend** (Express + SSE) on port 8787 — runs the actual agent pipeline
- **Frontend** (Vite + React) on port 5173 — renders the live delegation tree

If you prefer two terminals: `npm run server` in one, `npm run web` in the other.

---

## Reading the console output

When a run starts, the terminal shows rich colour-coded logs that mirror
exactly what the UI shows — useful for presenting with a terminal visible
alongside the browser.

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  RUN START  ·  mode: PRODUCTION
  Topic: "Impact of AI on creative industries"
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

[COORDINATOR] decompose — starting
  prompt: "Break the topic into 4 subtopics that give BROAD..."
✓  decompose done (1.2s) — 4 subtopics
    1. AI tools in visual arts and design
    2. AI-generated music and audio creation
    3. AI writing assistants and content creation
    4. Economic and labour impact on creative workers

[SEARCH] spawning 4 subagents in PARALLEL (Promise.all)
  ↳ Task 1.3: all spawned in one turn — latency = slowest, not sum
[SEARCH] "AI tools in visual arts..." — started
[SEARCH] "AI-generated music..." — started
[SEARCH] "AI writing assistants..." — started
[SEARCH] "Economic and labour..." — started
✓  "AI tools in visual arts..." done (987ms)
    claim:  "Generative AI tools are now used by 67% of professional designers..."
    source: designweek.co.uk/ai-survey-2024    date: 2024-06
...
✓  All 4 search agents done in 1.1s (parallel)

[ANALYSIS] starting — mode: PRODUCTION
  Preserving claim→source→date mapping intact (no model call needed)
✓  4 evidence objects — provenance intact

[SYNTHESIS] starting
  Explicit context: all 4 structured findings in prompt (Task 1.3)
[SYNTHESIS] done (1.4s)
  Summary: "AI is reshaping creative industries across..."
✓  Citations: 4 — sources preserved end-to-end

[COORDINATOR] coverage check — starting
  ↳ Task 1.2: coordinator audits its own decomposition for gaps
✓  Coverage complete — no gaps found (876ms)

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  RUN DONE  ·  mode: PRODUCTION  ·  total: 5.1s
✓  Complete and attributable — 4 citation(s) preserved
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

In **naive** mode, warnings appear at each failure point — great for narrating
what's going wrong and why, as it happens:

```
⚠  Lazy prompt — 3 subtopics, no breadth instruction (Task 1.2 failure)
⚠  Only 3 subtopics — narrow scope silently misses whole domains
⚠  Task 1.3 failure: sequential — latency multiplies with each agent
⚠  Prose blob — source: null, date: null (provenance failure origin)
⚠  FLATTENING all findings into one string — SOURCES DESTROYED HERE
⚠  0 citations — every subagent "succeeded", failure was upstream (Exam Q7)
```

---

## Live demo script (session guide)

### Step 1 — Production run (start here)

1. Select **Production-ready** mode (green).
2. Type a topic the audience suggests — anything works.
3. Click **Run research** and narrate as the tree animates:

   > *"The coordinator starts — it decomposes the topic into four subtopics
   > with an explicit breadth instruction."*

   Point to the search nodes lighting up **all at once**:

   > *"All four search subagents fire simultaneously. That's Promise.all —
   > equivalent to emitting multiple Task tool calls in a single response.
   > Latency equals the slowest agent, not the sum."*

   Point to the timing badges (top-left of each node) — the search nodes
   will all show similar times because they ran in parallel.

   Point to the edge labels:

   > *"Each edge shows what data flows along it. Every search agent gets
   > both the overall topic AND its specific subtopic — Task 1.3 says
   > subagents have isolated context, so we must pass it explicitly."*

   When analysis lights up:

   > *"Analysis preserves the claim→source→date mapping intact. No model
   > call needed — the structure was already right. Watch what happens to
   > this step in naive mode."*

   When synthesis completes — show the report with citations:

   > *"The final report has four citations, each with a source and date,
   > traceable all the way back to the search step. Task 5.6: provenance
   > preservation."*

   When Coverage Check lights up (production only):

   > *"The coordinator circles back and asks: did my decomposition miss
   > anything? This self-audit closes the loop. It's entirely absent in
   > naive mode."*

   Click any completed node to open the **payload inspector**:

   > *"This shows exactly what the agent received and what it returned.
   > Subagents have isolated context — this is literally everything the
   > agent knew."*

---

### Step 2 — Naive run (same topic)

Switch to **Naive** mode. Type the **exact same topic**. Click Run.

Narrate the differences as they appear:

| What to point at | What to say |
|---|---|
| Only 3 search nodes appear | "Three subtopics, lazy prompt. Whole domains missed silently — no error, no warning." |
| Nodes light up **one at a time** | "Serial for loop. Each agent waits for the previous. Same work — avoidably multiplied latency." |
| Edge label says `prose blob` | "No structured output — source and date are null. This is where the provenance failure originates." |
| Analysis node | "Analysis joins everything into one string. Sources are destroyed here. Point of no return." |
| Report shows 0 citations | "Zero citations. Every subagent returned a result. Every one 'succeeded'." |
| No Coverage Check node | "No self-audit. The coordinator never discovers what it missed." |

Land the point:

> *"Q7 on the exam asks: every subagent succeeded, yet the output is
> wrong. What failed? The coordinator. Narrow decomposition, no
> parallelism, no provenance, no self-check. The failure is upstream —
> invisible in the subagent results."*

---

### Step 3 — Open the code

Open `server/agents.js`. The difference between the two runs is a handful
of deliberate choices:

```js
// Production: broad prompt, 4 subtopics, explicit breadth guard
// Naive:      lazy prompt, 3 subtopics, no guard

// Production: Promise.all — all at once
// Naive:      for loop — one at a time

// Production: structured JSON output {claim, source, date}
// Naive:      prose blob — source: null, date: null

// Production: analysis preserves the mapping
// Naive:      analysis joins to string — sources gone

// Production: coverage check at the end
// Naive:      no check — gaps never discovered
```

> *"Good multi-agent architecture is judgment, not magic. These are
> conscious choices. You can walk every exam task statement directly to
> a line in this file."*

---

## UI features

| Feature | How to use |
|---|---|
| **Live narration strip** | Updates below the tree as each event fires — shows plain-English explanation + CCA-F task reference |
| **Edge labels** | Show what data flows between agents (topic · subtopic, claim · source · date, etc.) |
| **Timing badges** | Top-left of each completed node — compare parallel vs serial search times |
| **Payload inspector** | Click any completed node — shows Input → Output side by side in full JSON |
| **Coverage Check node** | Appears in production tree only — shows what the coordinator audits |
| **Console logs** | Terminal shows colour-coded logs with warnings at each naive failure point |

---

## Architecture

```
research-agents/
├── server/
│   ├── agents.js     ← The teaching file. Real coordinator + subagents.
│   │                   Colour-coded console logs at every step.
│   └── server.js     ← SSE endpoint. Streams real execution events to UI.
├── web/
│   └── src/
│       ├── App.jsx   ← Live tree. Animates from real SSE events.
│       │               Narration strip, timing badges, payload inspector.
│       └── main.jsx
├── vite.config.js    ← Proxies /research and /health to :8787
└── package.json      ← `npm run dev` starts both servers
```

---

## Production vs Naive: exactly what changes

| | Production | Naive |
|---|---|---|
| **Decomposition** | 4 subtopics, explicit breadth guard | 3 subtopics, lazy instruction |
| **Search spawning** | `Promise.all` — parallel | `for` loop — serial |
| **Context passing** | Overall topic + subtopic | Subtopic only |
| **Search output** | `{claim, source, date}` JSON | Prose blob, `source: null` |
| **Analysis** | Preserves provenance mapping | Joins to one string — sources gone |
| **Synthesis input** | All structured findings | Flattened prose blob |
| **Citations in report** | Preserved end-to-end | 0 — nothing to cite |
| **Coverage check** | Yes — coordinator audits gaps | No — never runs |

---

## Suggested improvements (next steps for your session)

- **Side-by-side mode** — run production and naive simultaneously in a split view so the audience can see the timing difference in real time.
- **Prompt viewer** — add the raw `system` + `user` prompt to the payload inspector panel so the audience can see exactly what each subagent was told.
- **Step-through mode** — pause between pipeline steps, letting the presenter narrate before continuing.
- **Real search tool** — swap the invented sources with a real web-search MCP tool. The provenance mechanics are identical; the demo becomes even more compelling.

---

## Notes

- Uses `claude-sonnet-4-6` by default — change `MODEL` in `server/agents.js` if needed.
- Search subagents invent a plausible representative source rather than hitting a real search API. This keeps the demo dependency-free while still exercising the real provenance-passing mechanics.
- Costs are small per run (a handful of short Sonnet calls), but it **is** real usage against your key.
- The `.env` file lives at the project root and is loaded via `node --env-file=.env` (Node 20+ built-in, no dotenv package needed).
