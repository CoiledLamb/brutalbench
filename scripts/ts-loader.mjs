import { register } from 'node:module';

/**
 * Registers a minimal relative `.ts` specifier resolver so `node --test` can execute
 * bundler-resolution TypeScript modules directly on Node 22+ without build artifacts
 * or third-party test runners.
 */
const HOOK_SOURCE = `
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (
      context.parentURL &&
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\\.[a-z0-9]+$/i.test(specifier)
    ) {
      const candidateUrl = new URL(specifier + '.ts', context.parentURL);
      if (fs.existsSync(fileURLToPath(candidateUrl))) {
        return nextResolve(candidateUrl.href, context);
      }
    }
    throw err;
  }
}
`;

register(`data:text/javascript;charset=utf-8,${encodeURIComponent(HOOK_SOURCE)}`);
