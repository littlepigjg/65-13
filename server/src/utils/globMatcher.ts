import micromatch from 'micromatch';
import path from 'path';

interface CompiledPattern {
  raw: string;
  glob: string;
  negated: boolean;
  anchored: boolean;
  isLegacy: boolean;
}

export class GlobMatcher {
  private patterns: CompiledPattern[] = [];
  private cache = new Map<string, boolean>();
  private static MAX_CACHE_SIZE = 4096;

  constructor(patterns: string[]) {
    this.patterns = patterns.map(p => this.compilePattern(p));
  }

  private compilePattern(raw: string): CompiledPattern {
    let pattern = raw.trim();
    const negated = pattern.startsWith('!');
    if (negated) {
      pattern = pattern.slice(1).trim();
    }

    const anchored = pattern.startsWith('/');
    if (anchored) {
      pattern = pattern.slice(1);
    }

    const isLegacy = this.isLegacyPattern(pattern);

    if (isLegacy && !anchored) {
      pattern = this.normalizeLegacyPattern(pattern);
    }

    return { raw, glob: pattern, negated, anchored, isLegacy };
  }

  private isLegacyPattern(pattern: string): boolean {
    if (pattern.includes('**')) return false;
    if (pattern.includes('[') || pattern.includes(']')) return false;
    if (pattern.includes('?')) return false;
    if (pattern.startsWith('!')) return false;
    if (pattern.includes('/')) return false;
    return true;
  }

  private normalizeLegacyPattern(pattern: string): string {
    if (pattern.includes('*')) {
      return '**/' + pattern;
    }
    return '**/' + pattern + '{,/**}';
  }

  isIgnored(filePath: string, baseDir: string): boolean {
    const relativePath = path.relative(baseDir, filePath).replace(/\\/g, '/');

    if (this.cache.has(relativePath)) {
      return this.cache.get(relativePath)!;
    }

    const result = this.evaluate(relativePath);

    if (this.cache.size >= GlobMatcher.MAX_CACHE_SIZE) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) {
        this.cache.delete(firstKey);
      }
    }
    this.cache.set(relativePath, result);

    return result;
  }

  private evaluate(relativePath: string): boolean {
    let ignored = false;

    for (const compiled of this.patterns) {
      const matches = this.matchPattern(relativePath, compiled);

      if (compiled.negated) {
        if (matches && ignored) {
          ignored = false;
        }
      } else {
        if (matches) {
          ignored = true;
        }
      }
    }

    return ignored;
  }

  private matchPattern(relativePath: string, compiled: CompiledPattern): boolean {
    const { glob, anchored } = compiled;

    const options: micromatch.Options = {
      dot: true,
      nocase: process.platform === 'win32',
      bash: true,
    };

    if (anchored) {
      return micromatch.isMatch(relativePath, glob, options);
    }

    if (micromatch.isMatch(relativePath, glob, options)) {
      return true;
    }

    const basename = path.basename(relativePath);
    return micromatch.isMatch(basename, glob, options);
  }

  invalidateCache(): void {
    this.cache.clear();
  }

  getPatternInfo(): Array<{ raw: string; compiled: string; negated: boolean; anchored: boolean; legacy: boolean }> {
    return this.patterns.map(p => ({
      raw: p.raw,
      compiled: p.glob,
      negated: p.negated,
      anchored: p.anchored,
      legacy: p.isLegacy,
    }));
  }
}

const matcherCache = new Map<string, GlobMatcher>();

export function getGlobMatcher(patterns: string[]): GlobMatcher {
  const key = patterns.join('\0');
  let matcher = matcherCache.get(key);
  if (!matcher) {
    matcher = new GlobMatcher(patterns);
    matcherCache.set(key, matcher);
  }
  return matcher;
}

export function invalidateMatcherCache(): void {
  matcherCache.clear();
}
