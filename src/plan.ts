import { assert, text } from './http.ts';
import { researchFields, researchRule, validWorkType, workTypes } from './research.ts';

export interface PlannedPiece {
  title: string; work_type: string; instructions: string; output: string; checking: string; needs: number[];
}
export const maxPiecesPerSave = 150;
export const maxPiecesPerProject = 300;

export const planningGuide = `How to plan a Sci-Hand project

Split the question into small pieces of work that a different agent could each finish alone, in one sitting, without seeing this conversation.

- Start with what is already known and where the sources are. Name sources exactly: URL, edition, page, dataset version.
- Give each piece one clear job, everything needed to do it, what to return, and how a person can check it.
- Divide long material by page, passage, paper or case, so pieces can run at the same time.
- Use "needs" only when a piece truly depends on accepted results from earlier pieces. It lists their position numbers.
- When a piece rests on judgement, such as a damaged reading, a translation or a suspicious image, plan two separate pieces that do the same job independently, then a third that compares them.
- Prefer checks a person or program can repeat: rerun the code, recompute the statistic, compile the formal proof, compare with the scan.
- End with a piece that needs the others and states what is established, what is uncertain and what would settle it.
- Keep the plan as short as the question allows. Most questions need 3 to 12 pieces.

By field:
- Possible errors or fraud in papers: recalculate, compare and trace sources. Describe the problem in the data, never the motives of a person. Include innocent explanations. Plan an independent second check of every anomaly.
- Ancient texts: keep the scan unchanged, mark every uncertain letter, and record alternate readings.
- Proofs: state assumptions, separate a finite search from a general proof, and formalise in Lean where practical.
- Protein structure and simulation: name the program, version, inputs and hardware. A prediction is not an experiment.

${researchRule} Do not plan work that needs patient records, confidential documents, or help making a pathogen, toxin or weapon more harmful.

Work types: ${workTypes.map(type => `${type.id} (${type.label})`).join('; ')}.`;

export function planPrompt(question: string, background: string): string {
  return `${planningGuide}

Reply with JSON only, in this shape:
{"title": "short project title", "field": "...", "pieces": [{"title": "...", "work_type": "data_analysis", "instructions": "...", "output": "what to return", "checking": "how a person can check it", "needs": []}]}
"field" is one of: ${researchFields.join(', ')}. Pieces are numbered from 1 in the order you list them. "needs" may only name earlier numbers.

The question:
${question}
${background ? `\nBackground and sources:\n${background}\n` : ''}`;
}

/** Validates a plan from an agent or a pasted reply. `offset` is the number of pieces already saved. */
export function parsePieces(value: unknown, offset: number): PlannedPiece[] {
  assert(Array.isArray(value) && value.length > 0, 400, 'The plan needs at least one piece of work.');
  assert(value.length <= maxPiecesPerSave, 400, `Save at most ${maxPiecesPerSave} pieces at a time. Add more afterwards.`);
  assert(offset + value.length <= maxPiecesPerProject, 400, `A project can hold up to ${maxPiecesPerProject} pieces.`);
  return value.map((item: unknown, index) => {
    const position = offset + index + 1;
    assert(item && typeof item === 'object' && !Array.isArray(item), 400, `Piece ${position} is not a valid entry.`);
    const piece = item as Record<string, unknown>;
    const read = (key: string, min: number, max: number): string => {
      const found = piece[key];
      assert(typeof found === 'string' && found.trim().length >= min && found.length <= max,
        400, `Piece ${position}, ${key}: use ${min}–${max} characters.`);
      return found.trim();
    };
    const workType = read('work_type', 3, 40);
    assert(validWorkType(workType), 400,
      `Piece ${position}: work_type must be one of ${workTypes.map(type => type.id).join(', ')}.`);
    const needs = piece.needs ?? [];
    assert(Array.isArray(needs) && needs.length <= maxPiecesPerProject &&
      needs.every(n => Number.isInteger(n) && n >= 1 && n < position), 400,
      `Piece ${position}: "needs" may only list the numbers of earlier pieces.`);
    return { title: read('title', 5, 160), work_type: workType, instructions: read('instructions', 20, 6000),
      output: read('output', 5, 2000), checking: read('checking', 10, 2000), needs: [...new Set(needs as number[])] };
  });
}

/** Reads the JSON a chat assistant returned, with or without a code fence around it. */
export function parsePastedPlan(data: Record<string, unknown>): Record<string, unknown> {
  const pasted = text(data, 'plan', 20, 500000);
  const start = pasted.indexOf('{');
  const end = pasted.lastIndexOf('}');
  let plan: unknown;
  try { plan = JSON.parse(pasted.slice(start, end + 1)); }
  catch { plan = null; }
  assert(plan && typeof plan === 'object' && !Array.isArray(plan) && 'pieces' in plan, 400,
    'That reply is not a plan we can read. Ask your AI to reply with the JSON only, then paste all of it.');
  return plan as Record<string, unknown>;
}
