export type StudentAction =
  | 'attentive'
  | 'calming'
  | 'whispering'
  | 'tapping'
  | 'chatting'
  | 'passing_note'
  | 'raising_hand'
  | 'defensive'
  | 'fidgeting';

export type DisciplineQuality = 'excellent' | 'effective' | 'mixed' | 'poor';

export interface StudentProfile {
  id: string;
  name: string;
  row: 1 | 2 | 3; // 1 = Front, 2 = Middle, 3 = Back
  seatIndex: number; // 0..3 left to right across aisle
  x: number;
  z: number;
  hairColor: number;
  shirtTone: number;
}

export interface StudentReactionState {
  studentId: string;
  name: string;
  row: 1 | 2 | 3;
  action: StudentAction;
  dialogue?: string;
  emotion: string;
}

export interface CoachingFeedback {
  disciplineQuality: DisciplineQuality;
  calmDelta: number;
  classResponseSummary: string;
  positiveFeedback: string;
  textAndWords: string;
  toneAndVoice: string;
  bodyLanguageAndPosture: string;
  facialExpression: string;
  nextStepPrompt: string;
}

export interface EvaluationResponse extends CoachingFeedback {
  studentReactions: StudentReactionState[];
  updatedCalmScore: number;
}

export interface SimulationScenario {
  id: string;
  title: string;
  subject: string;
  summary: string;
  promptHint: string;
  recommendedProximityFeet: number;
  initialCalm: number;
  thumbnailUrl?: string;
  initialReactions: Record<string, StudentAction>;
  focusStudentIds: string[];
  ambientWhisperRow: 1 | 2 | 3;
  openingLines: Array<{
    studentId: string;
    name: string;
    row: 1 | 2 | 3;
    line: string;
    spokenLine?: string;
  }>;
}

export interface TurnLogEntry {
  id: string;
  timestamp: string;
  teacherText: string;
  proximityFeet: number;
  disciplineQuality: DisciplineQuality;
  calmScore: number;
  classResponseSummary: string;
  dialogueLines: Array<{ studentId: string; name: string; row: 1 | 2 | 3; line: string }>;
  coaching: CoachingFeedback;
}

export interface TwoWeekStepCheck {
  stepTitle: string;
  status: 'done' | 'partial' | 'missed';
  note: string;
}

export interface TwoWeekEvaluationResponse extends EvaluationResponse {
  settleDurationSeconds: number;
  seatedStudentsTarget: number;
  stepChecks: TwoWeekStepCheck[];
}

export interface LessonFlowEvaluationResponse extends EvaluationResponse {
  completedScenesCount: number;
  stepChecks: TwoWeekStepCheck[];
}
