import { describe, expect, it } from 'vitest';
import { formatReportedBytes } from './format';

describe('formatReportedBytes', () => {
  // Server 0.97 may leave a byte figure out; "0 B" would claim it is empty.
  it('says unknown for a figure the node did not report', () => {
    expect(formatReportedBytes(null)).toBe('unknown');
    expect(formatReportedBytes(undefined)).toBe('unknown');
  });

  it('formats a reported figure as formatBytes does', () => {
    expect(formatReportedBytes(0)).toBe('-');
    expect(formatReportedBytes(2048)).not.toBe('unknown');
  });
});
