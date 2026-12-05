import type React from 'react';
import { BounceModule, type BounceModuleProps } from './bounce/BounceModule';
import { SoundModule, type SoundModuleProps } from './sound/SoundModule';

export * from './bounce/bounceEngine';
export { BounceModule, type BounceModuleProps };

export * from './sound/soundEngine';
export { SoundModule, type SoundModuleProps };

export type ExpansionModuleId = 'bounce' | 'sound';

export interface ExpansionModuleDescriptor {
  id: ExpansionModuleId;
  title: string;
  subtitle: string;
  mathTopic: string;
  component: React.FC;
}

/**
 * Plug-and-play registry of expansion discovery modules for Mathematics in Motion.
 */
export const EXPANSION_MODULES: Record<ExpansionModuleId, ExpansionModuleDescriptor> = {
  bounce: {
    id: 'bounce',
    title: 'Mathematics in Bounce',
    subtitle: 'Ball-drop rebounds & constant height ratios',
    mathTopic: 'Geometric Progression & Exponential Decay (hₙ = h₀ · rⁿ)',
    component: BounceModule,
  },
  sound: {
    id: 'sound',
    title: 'Mathematics in Sound',
    subtitle: 'Oscilloscope waveforms, pitch & octave doubling',
    mathTopic: 'Sine Waves, Inverse Period & Octave Law (fₙ = f₀ · 2^(n/12))',
    component: SoundModule,
  },
};
