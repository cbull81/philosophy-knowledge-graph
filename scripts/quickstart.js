/**
 * Philosophy Knowledge Graph — Quick-start crawler
 * Run: node scripts/quickstart.js
 *
 * Fetches a curated list of ~65 key philosophical articles and their outlinks.
 * Produces a smaller but immediately usable graph in ~3 minutes.
 * Use this while waiting for the full crawler (npm run crawl) rate limit to expire.
 *
 * Requires: Node.js >= 18 (native fetch)
 */

import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { analyseGraphForCrawler } from "./analyseGraph.js";

// Load .env so ANTHROPIC_API_KEY is available without manual export
try {
  const envText = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../.env"), "utf8");
  for (const line of envText.split("\n")) {
    const m = line.match(/^\s*([^#=\s][^=]*?)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
  }
} catch { /* .env is optional */ }

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT_PATH = resolve(__dirname, "../public/philosophy_graph.json");

const WIKI_API = "https://en.wikipedia.org/w/api.php";
const DELAY_MS = 1500;
const MAX_EXTRACT_CHARS = 4000;

// ── Curated seed articles covering major philosophical domains ─────────────────
const SEED_ARTICLES = [
  // Metaphysics & Ontology
  { title: "Metaphysics", domain: "Metaphysics" },
  { title: "Ontology", domain: "Metaphysics" },
  { title: "Substance theory", domain: "Metaphysics" },
  { title: "Causality", domain: "Metaphysics" },
  { title: "Free will", domain: "Metaphysics" },
  { title: "Personal identity", domain: "Metaphysics" },
  { title: "Modal realism", domain: "Metaphysics" },
  { title: "Universals (metaphysics)", domain: "Metaphysics" },

  // Epistemology
  { title: "Epistemology", domain: "Epistemology" },
  { title: "Empiricism", domain: "Epistemology" },
  { title: "Rationalism", domain: "Epistemology" },
  { title: "Skepticism", domain: "Epistemology" },
  { title: "A priori and a posteriori", domain: "Epistemology" },
  { title: "Foundationalism", domain: "Epistemology" },
  { title: "Justified true belief", domain: "Epistemology" },
  { title: "Truth", domain: "Epistemology" },

  // Ethics
  { title: "Ethics", domain: "Ethics" },
  { title: "Consequentialism", domain: "Ethics" },
  { title: "Deontological ethics", domain: "Ethics" },
  { title: "Virtue ethics", domain: "Ethics" },
  { title: "Utilitarianism", domain: "Ethics" },
  { title: "Moral realism", domain: "Ethics" },
  { title: "Meta-ethics", domain: "Ethics" },
  { title: "Moral relativism", domain: "Ethics" },

  // Logic
  { title: "Logic", domain: "Logic" },
  { title: "Propositional calculus", domain: "Logic" },
  { title: "First-order logic", domain: "Logic" },
  { title: "Modal logic", domain: "Logic" },
  { title: "Syllogism", domain: "Logic" },
  { title: "Argument", domain: "Logic" },
  { title: "Validity (logic)", domain: "Logic" },

  // Philosophy of Mind
  { title: "Philosophy of mind", domain: "Philosophy of mind" },
  { title: "Consciousness", domain: "Philosophy of mind" },
  { title: "Qualia", domain: "Philosophy of mind" },
  { title: "Physicalism", domain: "Philosophy of mind" },
  { title: "Dualism (philosophy of mind)", domain: "Philosophy of mind" },
  { title: "Functionalism (philosophy of mind)", domain: "Philosophy of mind" },
  { title: "Intentionality", domain: "Philosophy of mind" },

  // Philosophy of Language
  { title: "Philosophy of language", domain: "Philosophy of language" },
  { title: "Meaning (philosophy of language)", domain: "Philosophy of language" },
  { title: "Reference", domain: "Philosophy of language" },
  { title: "Speech act", domain: "Philosophy of language" },
  { title: "Sense and reference", domain: "Philosophy of language" },
  { title: "Propositional attitude", domain: "Philosophy of language" },

  // Political Philosophy
  { title: "Political philosophy", domain: "Political philosophy" },
  { title: "Social contract", domain: "Political philosophy" },
  { title: "Justice", domain: "Political philosophy" },
  { title: "Liberalism", domain: "Political philosophy" },
  { title: "Liberty", domain: "Political philosophy" },
  { title: "Natural rights", domain: "Political philosophy" },

  // Philosophy of Science
  { title: "Philosophy of science", domain: "Philosophy of science" },
  { title: "Scientific method", domain: "Philosophy of science" },
  { title: "Falsifiability", domain: "Philosophy of science" },
  { title: "Scientific realism", domain: "Philosophy of science" },
  { title: "Inductive reasoning", domain: "Philosophy of science" },

  // Phenomenology & Existentialism
  { title: "Phenomenology (philosophy)", domain: "Phenomenology" },
  { title: "Existentialism", domain: "Existentialism" },
  { title: "Being", domain: "Phenomenology" },
  { title: "Absurdism", domain: "Existentialism" },

  // Analytic & Continental
  { title: "Analytic philosophy", domain: "Analytic philosophy" },
  { title: "Logical positivism", domain: "Analytic philosophy" },
  { title: "Continental philosophy", domain: "Continental philosophy" },
  { title: "Pragmatism", domain: "Pragmatism" },

  // Aesthetics
  { title: "Aesthetics", domain: "Aesthetics" },
  { title: "Sublime (philosophy)", domain: "Aesthetics" },

  // Philosophy of Religion
  { title: "Philosophy of religion", domain: "Philosophy of religion" },
  { title: "Existence of God", domain: "Philosophy of religion" },
  { title: "Problem of evil", domain: "Philosophy of religion" },
];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function wikiGet(params) {
  const url = new URL(WIKI_API);
  Object.entries({ ...params, format: "json" }).forEach(([k, v]) =>
    url.searchParams.set(k, v)
  );
  const maxAttempts = 4;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let res;
    try {
      res = await fetch(url.toString(), {
        headers: {
          "User-Agent": "PhilosophyKnowledgeGraphCrawler/1.0 (educational research)",
          "Accept": "application/json",
        },
      });
    } catch (err) {
      if (attempt === maxAttempts - 1) throw err;
      await sleep(DELAY_MS * (attempt + 2));
      continue;
    }
    if (res.status === 429) {
      const wait = DELAY_MS * Math.pow(2, attempt + 1);
      console.warn(`\n  Rate limited, waiting ${(wait / 1000).toFixed(1)}s...`);
      await sleep(wait);
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  }
  throw new Error("Max retries exceeded");
}

function titleToId(title) {
  return title.replace(/\s+/g, "_");
}

async function fetchArticlesBatch(titles) {
  const data = await wikiGet({
    action: "query",
    prop: "extracts|info|categories",
    titles: titles.join("|"),
    redirects: "1",
    explaintext: "1",
    exsectionformat: "plain",
    inprop: "url",
    cllimit: "20",
    clshow: "!hidden",
    exintro: "1",
  });

  const pages = Object.values(data.query?.pages || {});
  const results = [];
  for (const page of pages) {
    if (!page || page.missing !== undefined) continue;
    const categories = (page.categories || [])
      .map((c) => c.title.replace(/^Category:/, ""))
      .filter((c) => !/Wikipedia|Articles|Pages|CS1|Use |All |Good |Featured/.test(c));
    results.push({
      id: titleToId(page.title),
      title: page.title,
      extract: (page.extract || "").slice(0, MAX_EXTRACT_CHARS),
      url: page.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title)}`,
      categories,
    });
  }
  return results;
}

async function fetchOutlinksBatch(titles) {
  const data = await wikiGet({
    action: "query",
    prop: "links",
    titles: titles.join("|"),
    pllimit: "max",
    plnamespace: "0",
    redirects: "1",
  });
  const result = {};
  titles.forEach((t) => { result[t] = []; });
  const pages = Object.values(data.query?.pages || {});
  for (const page of pages) {
    if (page.title) {
      result[page.title] = (page.links || []).map((l) => l.title);
    }
  }
  return result;
}

async function main() {
  console.log("=== Philosophy Knowledge Graph — Quick-start ===");
  console.log(`  Fetching ${SEED_ARTICLES.length} curated articles\n`);

  // Build domain lookup
  const domainMap = Object.fromEntries(SEED_ARTICLES.map((s) => [s.title, s.domain]));

  // ── Phase 1: Fetch article content (20 per batch) ────────────────────────────
  const titles = SEED_ARTICLES.map((s) => s.title);
  const ARTICLE_BATCH = 20;
  const articleResults = [];

  for (let i = 0; i < titles.length; i += ARTICLE_BATCH) {
    const batch = titles.slice(i, i + ARTICLE_BATCH);
    const batchNum = Math.floor(i / ARTICLE_BATCH) + 1;
    const total = Math.ceil(titles.length / ARTICLE_BATCH);
    process.stdout.write(`\r  Articles: batch ${batchNum}/${total}  `);
    try {
      const batchResult = await fetchArticlesBatch(batch);
      articleResults.push(...batchResult);
    } catch (err) {
      console.warn(`\n  Batch ${batchNum} failed: ${err.message}`);
    }
    if (i + ARTICLE_BATCH < titles.length) await sleep(DELAY_MS);
  }
  console.log(`\n  Got ${articleResults.length} articles`);

  const articles = articleResults.map((a) => ({
    ...a,
    philoDomain: domainMap[a.title] || "Philosophy",
  }));

  // ── Phase 2: Fetch outlinks (5 per batch — pllimit is global per request) ────
  const OUTLINK_BATCH = 5;
  const articleOutlinks = {};

  for (let i = 0; i < articles.length; i += OUTLINK_BATCH) {
    const batch = articles.slice(i, i + OUTLINK_BATCH).map((a) => a.title);
    const batchNum = Math.floor(i / OUTLINK_BATCH) + 1;
    const total = Math.ceil(articles.length / OUTLINK_BATCH);
    process.stdout.write(`\r  Outlinks: batch ${batchNum}/${total}  `);
    try {
      const batchResult = await fetchOutlinksBatch(batch);
      Object.assign(articleOutlinks, batchResult);
    } catch (err) {
      console.warn(`\n  Outlinks batch ${batchNum} failed: ${err.message}`);
    }
    if (i + OUTLINK_BATCH < articles.length) await sleep(DELAY_MS);
  }
  console.log();

  // ── Phase 3: Build edge graph ────────────────────────────────────────────────
  const titleSet = new Set(articles.map((a) => a.title));
  const idMap = Object.fromEntries(articles.map((a) => [a.title, a.id]));
  const edgeSet = new Set();
  const edges = [];

  for (const article of articles) {
    const outlinks = articleOutlinks[article.title] || [];
    for (const targetTitle of outlinks) {
      if (titleSet.has(targetTitle) && targetTitle !== article.title) {
        const key = [article.id, idMap[targetTitle]].sort().join("|||");
        if (!edgeSet.has(key)) {
          edgeSet.add(key);
          edges.push({ source: article.id, target: idMap[targetTitle] });
        }
      }
    }
  }

  // Prune orphans
  const connected = new Set();
  edges.forEach(({ source, target }) => { connected.add(source); connected.add(target); });
  const nodes = articles.filter((a) => connected.has(a.id));

  const domainCounts = {};
  nodes.forEach((n) => {
    domainCounts[n.philoDomain] = (domainCounts[n.philoDomain] || 0) + 1;
  });

  console.log("\n=== Graph Summary ===");
  console.log(`  Nodes: ${nodes.length}`);
  console.log(`  Edges: ${edges.length}`);
  console.log(`  Avg degree: ${((edges.length * 2) / nodes.length).toFixed(1)}`);

  // ── Phase 4: Claude analysis ──────────────────────────────────────────────────
  console.log("\nPhase 4: Claude analysis...");
  const insights = await analyseGraphForCrawler(nodes, edges);

  const output = {
    meta: {
      crawledAt: new Date().toISOString(),
      nodeCount: nodes.length,
      edgeCount: edges.length,
      domains: Object.keys(domainCounts).sort(),
      note: "Quick-start dataset (curated). Run `npm run crawl` for the full graph.",
      ...(insights && { insights }),
    },
    nodes,
    edges,
  };

  mkdirSync(resolve(__dirname, "../public"), { recursive: true });
  writeFileSync(OUTPUT_PATH, JSON.stringify(output, null, 2));
  console.log(`\n  Saved to: ${OUTPUT_PATH}`);
  console.log("  Run `npm run dev` to view the graph.");
}

main().catch((err) => {
  console.error("Failed:", err);
  process.exit(1);
});
