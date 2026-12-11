import { redactLogText, redactLogValue, type Logger, type LogContext } from '@voice-agent/logger';

export function createApiLogger(component = 'api'): Logger {
  const log = (
    level: 'info' | 'warn' | 'error' | 'debug',
    message: string,
    context?: LogContext,
  ) => {
    // AGY-06: segredos e dados pessoais nunca chegam à saída de log.
    const safeContext = context ? (redactLogValue(context) as Record<string, unknown>) : {};
    const entry = {
      ...safeContext,
      timestamp: new Date().toISOString(),
      level,
      component,
      message: redactLogText(message),
    };
    if (level === 'error') {
      console.error(JSON.stringify(entry));
    } else if (level === 'warn') {
      console.warn(JSON.stringify(entry));
    } else {
      console.log(JSON.stringify(entry));
    }
  };

  return {
    info: (msg, ctx) => log('info', msg, ctx),
    warn: (msg, ctx) => log('warn', msg, ctx),
    error: (msg, ctx) => log('error', msg, ctx),
    debug: (msg, ctx) => log('debug', msg, ctx),
  };
}
