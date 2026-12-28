export interface PieceView {
  id: string; position: number; title: string; work_type: string; instructions: string; output: string; checking: string;
  needs: number[]; status: string; ready: boolean; claimed: 'you' | 'someone' | null; claim_expires: number | null;
}
export interface ResultView {
  id: string; piece: string; excerpt: string; model: string; via: string; credit_name: string; decision: string;
  rationale: string; mine: boolean; by_owner: boolean;
  /** Position of the reopened piece that sent this result back for another review. */
  recheck: number | null;
}
export interface FullResult { answer: string; evidence: string; limitations: string; checks: string }
export interface ProjectView {
  project: {
    id: string; title: string; field: string; question: string; background: string; visibility: string; owner_name: string;
    rights: string; credit: string; moderator_note: string; content_version: number;
  };
  owner: boolean; joined: boolean; creditName: string | null; pieces: PieceView[]; results: ResultView[];
}
