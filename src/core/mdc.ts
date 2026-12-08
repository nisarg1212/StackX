import type { LoadMode, MdcFrontmatter } from '../types.js';

function stripQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseGlobsValue(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) {
    return [];
  }

  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    const inner = trimmed.slice(1, -1).trim();
    if (!inner) {
      return [];
    }
    return inner
      .split(',')
      .map((item) => stripQuotes(item))
      .filter((item) => item.length > 0);
  }

  const unquoted = stripQuotes(trimmed);
  if (!unquoted) {
    return [];
  }

  return unquoted
    .split(',')
    .map((item) => stripQuotes(item))
    .filter((item) => item.length > 0);
}

export function parseFrontmatter(content: string): {
  frontmatter?: MdcFrontmatter;
  rawFrontmatter?: string;
  body: string;
} {
  const normalized = content.startsWith('\uFEFF') ? content.slice(1) : content;
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(normalized);
  if (!match) {
    const emptyMatch = /^---\r?\n---(?:\r?\n|$)/.exec(normalized);
    if (emptyMatch) {
      return {
        frontmatter: {},
        rawFrontmatter: emptyMatch[0].trimEnd(),
        body: normalized.slice(emptyMatch[0].length),
      };
    }
    return { body: content };
  }

  const rawBlock = match[1] ?? '';
  const rawFrontmatter = match[0].trimEnd();
  const body = normalized.slice(match[0].length);
  const frontmatter: MdcFrontmatter = {};

  const lines = rawBlock.split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      i += 1;
      continue;
    }

    const kvMatch = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!kvMatch) {
      i += 1;
      continue;
    }

    const key = kvMatch[1];
    const valuePart = (kvMatch[2] ?? '').trim();

    if (key === 'alwaysApply') {
      const lowered = stripQuotes(valuePart).toLowerCase();
      if (lowered === 'true') {
        frontmatter.alwaysApply = true;
      } else if (lowered === 'false') {
        frontmatter.alwaysApply = false;
      }
      i += 1;
      continue;
    }

    if (key === 'name') {
      const val = stripQuotes(valuePart);
      if (val) {
        frontmatter.name = val;
      }
      i += 1;
      continue;
    }

    if (key === 'description') {
      if (valuePart === '|' || valuePart === '>') {
        const collected: string[] = [];
        i += 1;
        while (i < lines.length) {
          const nextLine = lines[i] ?? '';
          if (/^\s+/.test(nextLine)) {
            collected.push(nextLine.trim());
            i += 1;
          } else if (nextLine.trim() === '') {
            collected.push('');
            i += 1;
          } else {
            break;
          }
        }
        const joined = collected.join(' ').trim();
        if (joined) {
          frontmatter.description = joined;
        }
        continue;
      }

      const collected: string[] = [];
      if (valuePart) {
        collected.push(stripQuotes(valuePart));
      }
      i += 1;
      while (i < lines.length) {
        const nextLine = lines[i] ?? '';
        if (/^\s+[^-\s]/.test(nextLine)) {
          collected.push(stripQuotes(nextLine.trim()));
          i += 1;
        } else {
          break;
        }
      }
      const joined = collected.join(' ').trim();
      if (joined) {
        frontmatter.description = joined;
      }
      continue;
    }

    if (key === 'globs') {
      if (valuePart) {
        const parsed = parseGlobsValue(valuePart);
        if (parsed.length > 0) {
          frontmatter.globs = parsed;
        }
        i += 1;
        continue;
      }

      const items: string[] = [];
      i += 1;
      while (i < lines.length) {
        const nextLine = lines[i] ?? '';
        const bulletMatch = /^\s*-\s*(.+)$/.exec(nextLine);
        if (bulletMatch) {
          const item = stripQuotes(bulletMatch[1] ?? '');
          if (item) {
            items.push(item);
          }
          i += 1;
        } else if (nextLine.trim() === '') {
          i += 1;
        } else {
          break;
        }
      }
      if (items.length > 0) {
        frontmatter.globs = items;
      }
      continue;
    }

    i += 1;
  }

  return { frontmatter, rawFrontmatter, body };
}

export function classifyMdcLoadMode(frontmatter?: MdcFrontmatter): LoadMode {
  if (!frontmatter) {
    return 'always-on';
  }
  if (frontmatter.alwaysApply === true) {
    return 'always-on';
  }
  if (frontmatter.globs && frontmatter.globs.length > 0) {
    return 'conditional';
  }
  if (frontmatter.description && frontmatter.description.trim().length > 0) {
    return 'on-demand';
  }
  return 'always-on';
}
