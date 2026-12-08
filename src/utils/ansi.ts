export interface Styler {
  bold: (text: string) => string;
  dim: (text: string) => string;
  red: (text: string) => string;
  yellow: (text: string) => string;
  green: (text: string) => string;
  cyan: (text: string) => string;
  gray: (text: string) => string;
  magenta: (text: string) => string;
}

function wrap(code: number, resetCode: number, enabled: boolean): (text: string) => string {
  if (!enabled) {
    return (text: string) => text;
  }
  return (text: string) => `\u001b[${code}m${text}\u001b[${resetCode}m`;
}

export function shouldUseColor(explicitNoColor = false): boolean {
  if (explicitNoColor) {
    return false;
  }
  if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== '') {
    return false;
  }
  if (process.env.FORCE_COLOR === '0') {
    return false;
  }
  return Boolean(process.stdout.isTTY);
}

export function createStyler(useColor: boolean): Styler {
  return {
    bold: wrap(1, 22, useColor),
    dim: wrap(2, 22, useColor),
    red: wrap(31, 39, useColor),
    green: wrap(32, 39, useColor),
    yellow: wrap(33, 39, useColor),
    magenta: wrap(35, 39, useColor),
    cyan: wrap(36, 39, useColor),
    gray: wrap(90, 39, useColor),
  };
}

export function renderBar(percent: number, width = 28): string {
  const clamped = Math.max(0, Math.min(100, percent));
  const filled = Math.round((clamped / 100) * width);
  const empty = Math.max(0, width - filled);
  return `${'█'.repeat(filled)}${'░'.repeat(empty)}`;
}

export function formatTokens(n: number): string {
  return n.toLocaleString('en-US');
}
