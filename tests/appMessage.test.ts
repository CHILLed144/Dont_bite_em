import { describe, expect, it } from 'vitest';
import { appMessage } from '../src/runtime/appMessage';

describe('appMessage', () => {
  it('returns the expected bootstrap message', () => {
    expect(appMessage()).toBe('Face detector bootstrap is running.');
  });
});
