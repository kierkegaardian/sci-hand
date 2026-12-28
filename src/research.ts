export const researchFields = [
  'Mathematics', 'Computing', 'History', 'Archaeology', 'Languages',
  'Medicine', 'Biology', 'Physics', 'Chemistry', 'Other',
];

export const workTypes = [
  { id: 'transcription_translation', label: 'Transcription and research translation',
    hint: 'Extract or translate source material with page/region references, alternate readings and uncertainty.' },
  { id: 'image_analysis', label: 'Image analysis and evidence recovery',
    hint: 'Compare processing methods against an unchanged original. Label inferred detail; do not treat invented pixels as observations.' },
  { id: 'mathematics', label: 'Proof investigation and counterexample search',
    hint: 'Return explicit assumptions, checkable proof steps, a formal artifact or a reproducible bounded search.' },
  { id: 'simulation', label: 'Scientific simulation and prediction',
    hint: 'Specify the scientific tool, inputs, hardware and evaluation method. A narrative description is not an execution result.' },
  { id: 'data_analysis', label: 'Data extraction, analysis and method comparison',
    hint: 'Produce source-linked data, measurements or benchmark comparisons against a stated reference.' },
  { id: 'reproduction', label: 'Reproduction and independent verification',
    hint: 'Repeat an existing calculation, run or source check and return inspectable evidence of what happened.' },
];

export const researchRule = 'Every task must advance a stated research question through analysis, computation, evidence recovery or verification. Generic writing requests, paper ghostwriting and fabricated evidence are outside scope.';

export function validWorkType(value: string): boolean {
  return workTypes.some(type => type.id === value);
}
