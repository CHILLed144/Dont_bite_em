import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createDebugLogger,
  isDebugLoggingEnabled,
  setDebugLoggingEnabled,
} from '../src/runtime/debugLogger';

describe('debugLogger', () => {
  afterEach(() => {
    setDebugLoggingEnabled(false);
    vi.restoreAllMocks();
  });

  it('is disabled by default', () => {
    expect(isDebugLoggingEnabled()).toBe(false);
  });

  it('does not emit when debug logging is disabled', () => {
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const logger = createDebugLogger('TestScope');

    logger.debug('hello');

    expect(debugSpy).not.toHaveBeenCalled();
  });

  it('emits scoped messages when debug logging is enabled', () => {
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const logger = createDebugLogger('TestScope');

    setDebugLoggingEnabled(true);
    logger.debug('hello', { value: 1 });

    expect(debugSpy).toHaveBeenCalledWith('[TestScope]', 'hello', { value: 1 });
  });
});
