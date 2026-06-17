import Anthropic from "@anthropic-ai/sdk";

/**
 * Sends the graph topology to Claude for community labeling and bridge analysis.
 *
 * Expected response schema:
 * {
 *   "communities": { "<id>": { "label": "...", "explanation": "..." } },
 *   "bridges": [{ "title": "...", "explanation": "..." }]
 * }
 */
export async function analyseGraph({ nodes, edges, communities, centrality }) {
  const apiKey = import.meta.env.VITE_ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("VITE_ANTHROPIC_API_KEY not set in .env");

  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });

  // Group node titles by community
  const communityGroups = {};
  nodes.forEach((n) => {
    const c = communities[n.id] ?? 0;
    if (!communityGroups[c]) communityGroups[c] = [];
    communityGroups[c].push(n.title);
  });

  // Group by philoDomain for context
  const domainGroups = {};
  nodes.forEach((n) => {
    const d = n.philoDomain || "Unknown";
    if (!domainGroups[d]) domainGroups[d] = 0;
    domainGroups[d]++;
  });

  const topBridges = Object.entries(centrality)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 6)
    .map(([id]) => nodes.find((n) => n.id === id)?.title)
    .filter(Boolean);

  const communityBlock = Object.entries(communityGroups)
    .map(
      ([c, titles]) =>
        `  Community ${c} (${titles.length} nodes): ${titles.join(", ")}`
    )
    .join("\n");

  const edgeCount = edges.length;
  const avgDegree =
    nodes.length > 0 ? ((edgeCount * 2) / nodes.length).toFixed(1) : 0;

  const prompt = `You are a philosopher analysing the conceptual structure of philosophy through a knowledge graph of ${nodes.length} philosophical concepts and their relationships.

The graph was built from Wikipedia articles, but your task is to explain the underlying philosophical reality — how these concepts genuinely depend on, presuppose, or illuminate each other. Treat the graph topology as evidence of real philosophical relationships, not as an artifact of how a website happens to be organised.

CONCEPTS GROUPED BY DETECTED COMMUNITY (communities found via link-topology clustering):
${communityBlock}

CONCEPTS WITH HIGHEST STRUCTURAL CENTRALITY (ideas that philosophically connect the most other concepts):
${topBridges.join(", ")}

TASK — return a single JSON object with two keys:

1. "communities" — for each community, provide:
   - "label": a precise philosophical tradition or branch name (2–5 words, e.g. "Philosophy of Mind", "Moral Philosophy", "Analytic Epistemology")
   - "explanation": 2 sentences describing what philosophical ideas unite this cluster and what deep conceptual thread runs through them — focus on the philosophy, not on how the articles are linked

2. "bridges" — for each high-centrality concept, 1–2 sentences explaining what philosophical role makes it foundational across multiple fields: what does it presuppose, what does it make possible, and which otherwise-separate areas of philosophy does it connect?

Write as a philosopher explaining to another philosopher. Do not mention Wikipedia, link structure, or crawling.

Return ONLY valid JSON, no prose before or after:
{
  "communities": {
    "0": { "label": "...", "explanation": "..." },
    "1": { "label": "...", "explanation": "..." }
  },
  "bridges": [
    { "title": "...", "explanation": "..." }
  ]
}`;

  const msg = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 3500,
    temperature: 0.2,
    messages: [{ role: "user", content: prompt }],
  });

  const text = msg.content[0].text;
  const cleaned = text.replace(/^```(?:json)?\n?|\n?```$/gm, "").trim();
  return JSON.parse(cleaned);
}
