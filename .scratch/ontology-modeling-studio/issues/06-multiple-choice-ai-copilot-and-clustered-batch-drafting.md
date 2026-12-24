# 06: Multiple-choice AI modeling copilot and clustered batch drafting (>25 tables)

**What to build:** Build the right-hand conversational AI Modeling Copilot synchronized with the live Draft and pending canvas proposals. Whenever initial drafting or iterative refinement encounters semantic or binding ambiguities (such as splitting vs. unifying an entity table, picking between candidate join keys, or confirming business status filter definitions), the Copilot presents structured single-select or multi-select **Multiple-Choice Question Cards** where every question's final option allows custom free-text description (`其他：自定义描述`). Submitting answers dynamically updates or generates inline canvas diff proposals. Manual edits made by the user on the canvas or tables automatically feed into the AI's context on subsequent turns. When a user selects `> 25` catalog tables, the Copilot automatically clusters the tables into business sub-themes via schema/lineage analysis and uses a multiple-choice prompt to let the user draft iteratively cluster-by-cluster.

**Blocked by:** 05: Inline canvas diff proposal engine and LLM initial ontology drafting

**Status:** done

- [x] Right-hand AI Copilot panel displays conversation history alongside interactive single-select and multi-select Multiple-Choice Question Cards returned during initial drafting and iterative refinement turns.
- [x] Every Multiple-Choice Question Card includes a final custom-input option (`其他：自定义描述`) that expands a text field when selected, and users can also send direct natural-language refinement instructions when needed.
- [x] Submitting multiple-choice answers or chat instructions updates pending proposals (or creates a new proposal patch) directly on the canvas and structured tables without silently clobbering unconfirmed items.
- [x] Manual edits performed directly on the canvas or structured tables are reflected in the context snapshot sent to the LLM on the next turn so AI proposals never revert recent user edits unintentionally.
- [x] Selecting `> 25` OpenMetadata tables triggers automatic thematic clustering first, presenting a multiple-choice card so the user can choose which cluster to draft next and build out the ontology incrementally without overloading the prompt or canvas.
- [x] Automated tests verify multiple-choice answer submission (including custom free-text fallback), synchronization of manual Draft edits into Copilot context, and `> 25`-table clustering handoff.
