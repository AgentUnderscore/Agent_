/** When to use: reading a choice answer's winner, distribution and confidence. */
export interface DecisionChoiceAnswer {
  type: 'choice'
  name: string
  choice: string | boolean
  probabilities: Array<{ value: string | boolean; probability: number }>
  confidence: number
}

/** When to use: reading a predicate answer's probability and 0.5-threshold verdict. */
export interface DecisionPredicateAnswer {
  type: 'predicate'
  name: string
  probability: number
  /** The probability at a 0.5 cut-off, for callers that want a boolean. */
  answer: boolean
}

/** When to use: reading a score answer's value and graded distribution. */
export interface DecisionScoreAnswer {
  type: 'score'
  name: string
  score: number
  probabilities: Array<{ value: number; label: string; probability: number }>
  confidence: number
}

/** When to use: consuming any normalized answer from DecisionService. */
export type DecisionAnswer =
  | DecisionChoiceAnswer
  | DecisionPredicateAnswer
  | DecisionScoreAnswer

/** When to use: reporting token usage and cost of one decision call. */
export interface DecisionUsage {
  input?: number
  output?: number
  cost?: number
}
