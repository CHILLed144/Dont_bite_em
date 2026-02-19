export type DebugLogger = {
  debug: (...args: unknown[]) => void;
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
};

let debugLoggingEnabled = false;

export function isDebugLoggingEnabled(): boolean {
  return debugLoggingEnabled;
}

export function setDebugLoggingEnabled(enabled: boolean): void {
  debugLoggingEnabled = enabled;
}

export function createDebugLogger(scope: string): DebugLogger {
  const prefix = `[${scope}]`;

  const emit = (
    method: 'debug' | 'info' | 'warn' | 'error',
    args: unknown[],
  ): void => {
    if (!debugLoggingEnabled) {
      return;
    }

    const fn = console[method] as (...params: unknown[]) => void;
    fn(prefix, ...args);
  };

  return {
    debug: (...args: unknown[]): void => emit('debug', args),
    info: (...args: unknown[]): void => emit('info', args),
    warn: (...args: unknown[]): void => emit('warn', args),
    error: (...args: unknown[]): void => emit('error', args),
  };
}
