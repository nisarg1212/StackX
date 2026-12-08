import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    cli: 'src/cli.ts',
  },
  format: ['esm'],
  target: 'node18',
  platform: 'node',
  bundle: true,
  minify: true,
  clean: true,
  sourcemap: false,
  noExternal: ['gpt-tokenizer'],
});
