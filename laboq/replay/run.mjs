import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {parseArgs} from 'node:util';

// The Site bundler resolves these TypeScript imports without an extension.
const root = new URL('../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (!context.parentURL?.startsWith(root.href) || !/^\.\.?\//.test(specifier)) {
      return next(specifier, context);
    }
    try {
      return next(specifier, context);
    } catch (error) {
      if (error.code !== 'ERR_MODULE_NOT_FOUND' || /\.[a-z]+$/i.test(specifier)) throw error;
      return next(specifier + '.ts', context);
    }
  },
});

const {values, positionals} = parseArgs({
  allowPositionals: true,
  options: {
    'same-line': {type: 'boolean'},
    'fetch-public': {type: 'boolean'},
    help: {type: 'boolean'},
  },
});
if (values.help || positionals.length !== 1) {
  console.error('Usage: node replay/run.mjs <cards.json|YYYY-MM-DD> [--same-line] [--fetch-public]');
  process.exitCode = values.help ? 0 : 1;
} else {
  try {
    const {replay} = await import('./replay.mjs');
    const input = positionals[0];
    const request = /^\d{4}-\d{2}-\d{2}$/.test(input)
      ? {date: input} : JSON.parse(readFileSync(input === '-' ? 0 : input, 'utf8'));
    const output = await replay(request, {sameLine: !!values['same-line'], fetchPublic: !!values['fetch-public']});
    process.stdout.write(JSON.stringify(output, null, 2) + '\n');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
