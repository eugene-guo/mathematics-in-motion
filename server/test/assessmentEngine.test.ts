import { describe, expect, it } from 'vitest';
import type { Decisions } from '@google/genai';
import {
  buildDecisionQuestions,
  parseDecisionResponse,
  runOfflineAssessment,
  scoreToSignal,
} from '../src/assessmentEngine.js';
import { makeSampleContext } from './fixtures.js';

describe('assessmentEngine', () => {
  it('builds single-pass Decisions API batch with 7 score, 4 noul, and 2 choice questions', () => {
    const questions = buildDecisionQuestions();
    const entries = Object.entries(questions);
    expect(entries).toHaveLength(13);
    expect(entries.filter(([, q]) => q.type === 'score')).toHaveLength(7);
    expect(entries.filter(([, q]) => q.type === 'noul')).toHaveLength(4);
    expect(entries.filter(([, q]) => q.type === 'choice')).toHaveLength(2);
  });

  it('maps calibrated score levels cleanly to UnderstandingSignal', () => {
    expect(scoreToSignal(0.2)).toBe('not_observed');
    expect(scoreToSignal(1.1)).toBe('misconception_detected');
    expect(scoreToSignal(2.0)).toBe('emerging');
    expect(scoreToSignal(3.2)).toBe('developing');
    expect(scoreToSignal(3.9)).toBe('demonstrated');
  });

  it('parses Decisions API response with misconception detection and visual counter-example tools', () => {
    const mockDecisionRes: Decisions.CreateDecisionResponse = {
      answers: {
        obj_angular_speed_vs_period: {
          type: 'score',
          score: 1.1,
          confidence: 0.88,
          legend: {},
          probabilities: { '1': 0.88 },
        },
        misc_b_amplitude: { type: 'noul', noul: 0.93, confidence: 0.93 },
        misc_period_frequency: { type: 'noul', noul: 0.12, confidence: 0.88 },
        misc_constant_vertical_velocity: { type: 'noul', noul: 0.05, confidence: 0.95 },
        misc_midline_amplitude: { type: 'noul', noul: 0.08, confidence: 0.92 },
        next_action: {
          type: 'choice',
          choice: 'compare_double_speed',
          confidence: 0.89,
          probabilities: { compare_double_speed: 0.89 },
        },
        recommended_stage: {
          type: 'choice',
          choice: 'experiment',
          confidence: 0.91,
          probabilities: { experiment: 0.91 },
        },
      },
    };

    const result = parseDecisionResponse(
      mockDecisionRes,
      {
        utterance: 'If I spin it faster, B gets bigger so the wave gets taller.',
        context: makeSampleContext(),
      },
      180,
    );

    expect(result.provider).toBe('gemini-decisions');
    expect(result.detectedMisconceptions[0].id).toBe('misc_b_amplitude');
    expect(result.updatedAssessments.angular_speed_vs_period?.signal).toBe('misconception_detected');
    expect(result.decision.nextAction).toBe('compare_double_speed');
  });

  it('respects negation guard on misc_b_amplitude and adapts celebrate_discovery to current stage', () => {
    // Negated statement must NOT trigger misc_b_amplitude misconception
    const negatedRes = runOfflineAssessment({
      utterance: 'The amplitude does not change when spinning faster, only the period halves!',
      context: makeSampleContext({ stage: 'experiment' }),
    });
    expect(negatedRes.detectedMisconceptions).toHaveLength(0);
    expect(negatedRes.decision.nextAction).toBe('celebrate_discovery');

    // Stage 4 cluster celebration must NOT prematurely ask about tripling spin speed B
    const clusterCelebrate = runOfflineAssessment({
      utterance: 'The dots bunch closer at the top and bottom because it slows down vertically!',
      context: makeSampleContext({ stage: 'cluster' }),
    });
    expect(clusterCelebrate.decision.nextAction).toBe('celebrate_discovery');
    expect(clusterCelebrate.decision.guidingQuestion).not.toContain('tripled');
    expect(clusterCelebrate.decision.guidingQuestion.toLowerCase()).toContain('unspool');
  });

  it('detects triangle-wave and period-frequency misconceptions accurately offline', () => {
    const triangleRes = runOfflineAssessment({
      utterance: 'I think the graph will be a triangle zigzag because vertical speed is constant.',
      context: makeSampleContext({ stage: 'predict' }),
    });
    expect(triangleRes.detectedMisconceptions.map((m) => m.id)).toContain('misc_constant_vertical_velocity');
    expect(triangleRes.decision.nextAction).toBe('replay_slow_motion');

    const periodFreqRes = runOfflineAssessment({
      utterance: 'When B doubles, the period T also doubles and takes longer.',
      context: makeSampleContext({ stage: 'experiment' }),
    });
    expect(periodFreqRes.detectedMisconceptions.map((m) => m.id)).toContain('misc_period_frequency');
    expect(periodFreqRes.decision.nextAction).toBe('compare_double_speed');
  });
});
