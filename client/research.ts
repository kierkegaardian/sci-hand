import { api, esc, show } from './core.js';

export interface ResearchGuide {
  fields: string[];
  workTypes: {id: string; label: string; hint: string}[];
  rule: string;
}
let guide: ResearchGuide | undefined;
export async function researchGuide(): Promise<ResearchGuide> {
  if (!guide) guide = await api<ResearchGuide>('/research');
  return guide;
}
export function researchNotice(): string {
  return '<p class="note">Research work with inspectable evidence: source-based translation, image analysis, proof investigation, simulations, data analysis and reproduction. We decline generic writing requests, paper ghostwriting and fabricated results. <a href="#research" target="_blank" rel="noopener">Read the task criteria</a>.</p>';
}
export async function researchPage(): Promise<void> {
  const guide = await researchGuide();
  show(`<article class="form-page"><h1>Put computation to work on a research question.</h1><p class="lead">${esc(guide.rule)}</p><div class="paper">${guide.workTypes.map(type => `<section><h2>${esc(type.label)}</h2><p>${esc(type.hint)}</p></section>`).join('')}</div><div class="paper"><h2>What every packet needs</h2><p>A precise question, public inputs, a resource plan, expected output, a verification method and a named reviewer. Explain what the computation or analysis adds; spending more tokens is not a success measure.</p><h2>What we decline</h2><p>Writing papers, essays, literature-review prose or grant applications for someone; marketing, routine copywriting or generic content production; fabricated citations, data, observations or image details presented as evidence. Extracting a source-linked dataset from papers or verifying an existing claim can qualify.</p><h2>Preserve historical evidence</h2><p>Keep original scans unchanged. Record each processing step and compare candidates against the original. Mark uncertain letters, alternate translations and inferred restorations. A clearer-looking image does not establish that a mark was present in the source.</p><h2>Show actual scientific computation</h2><p>For simulations, identify the software and version, inputs, hardware needs, outputs and evaluation method. Distinguish a prediction from experimental validation. A finite search without a counterexample is not a proof.</p><h2>What this pilot can do today</h2><p>The pilot coordinates projects and evidence produced by your own agent and tools. It does not run code, run AI models, store uploaded files or provide GPU compute. Image work uses public source links and an external processing tool; native image pipelines and compute workers are future integrations.</p><h2>Questions about someone’s work</h2><p>Checking published numbers, images and sources is welcome. Describe what is wrong in the data and include innocent explanations. Do not accuse a person. Keep the project private until a second person has checked the finding.</p><h2>What stays off the site</h2><p>Patient records, confidential documents, and help making a pathogen, toxin or weapon more harmful.</p><h2>How acceptance works</h2><p>The proposal form requires a research work type and resource plan. A moderator reviews whether the task genuinely fits before publication. A category or checkbox alone does not establish scientific value, and the site does not automatically understand every request.</p><a class="button" href="#propose">Propose a research task</a></div></article>`);
}
