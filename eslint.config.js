import js from '@eslint/js';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import prettier from 'eslint-plugin-prettier';
import tseslint from 'typescript-eslint';

export default [
  js.configs.recommended,
  react.configs.flat.recommended,
  // JSX needs no React in scope, so an unused `import React` is an error.
  react.configs.flat['jsx-runtime'],
  reactHooks.configs.flat.recommended,
  // `npm run typecheck` owns undefined names and types, so only the rules a type
  // checker does not cover are added here.
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parser: tseslint.parser,
    },
    plugins: {
      prettier,
      '@typescript-eslint': tseslint.plugin,
    },
    rules: {
      'prettier/prettier': [
        'error',
        {
          endOfLine: 'auto',
        },
      ],
      'no-undef': 'off',
      // Overloads look like redeclarations to it.
      'no-redeclare': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': 'error',
      'react/prop-types': 'off',
      'no-restricted-syntax': [
        'error',
        {
          selector:
            ':matches(ImportDeclaration, ImportExpression, ExportNamedDeclaration, ExportAllDeclaration) > Literal.source[value=/^\\.{1,2}(\\u002F|$)/]:not([value=/\\.(ts|tsx|css|json|sqlite)(\\?.*)?$/])',
          message: 'Write the real file extension in relative imports.',
        },
      ],
    },
    settings: {
      react: {
        version: 'detect',
      },
    },
  },
  // The app checks a value that may be missing; only tests may assert it with `!`.
  {
    files: ['**/*.ts', '**/*.tsx'],
    ignores: ['tests/**', 'src/tests/**', '**/*.spec.ts', '**/*.spec.tsx'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'error',
    },
  },
];
