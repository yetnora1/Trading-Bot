import type { SetupTag } from '@trench/shared';
import { consolidationBreak } from './setups/consolidation-break';
import { momentumContinuation } from './setups/momentum-continuation';
import type { Sample, SetupDetector } from './types';

/**
 * The setup registry. To add a setup: create a file in setups/ implementing
 * SetupDetector and add it here. Nothing else in the system changes.
 * Order matters — first match wins.
 */
export const detectors: SetupDetector[] = [momentumContinuation, consolidationBreak];

export interface Classification {
  tag: SetupTag;
  detail?: string;
}

/** "unclassified" is the honest default — tokens are never forced into a setup. */
export function classify(samples: Sample[]): Classification {
  for (const detector of detectors) {
    const result = detector.detect(samples);
    if (result.matched) return { tag: detector.tag, detail: result.detail };
  }
  return { tag: 'unclassified' };
}
