import tseslint from 'typescript-eslint'

export default [
  {
    ignores: ['**/dist/**', '**/cdk.out/**', '**/coverage/**', '**/node_modules/**', '**/*.d.ts'],
  },
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    languageOptions: {
      parser: tseslint.parser,
      sourceType: 'module',
    },
    rules: {
      'no-constant-binary-expression': 'error',
      'no-self-compare': 'error',
      'no-unmodified-loop-condition': 'error',
      eqeqeq: 'error',
      'no-unsafe-optional-chaining': 'error',
    },
  },
]
