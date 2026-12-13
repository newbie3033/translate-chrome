import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/**', 'build/**', 'coverage/**'] },
  js.configs.recommended,
  {
    files: ['extension/*.js'],
    ignores: ['extension/{worker,vault,providers,usage}.js'],
    languageOptions: {
      globals: { ...globals.browser, chrome: 'readonly' },
    },
  },
  {
    files: ['extension/{content,ui}.js'],
    languageOptions: { sourceType: 'script' },
  },
  {
    files: ['extension/{content,pages,options,popup,dashboard}.js'],
    languageOptions: { globals: { Qingyi: 'readonly' } },
  },
  {
    files: ['extension/{worker,vault,providers,usage}.js'],
    languageOptions: { globals: { ...globals.serviceworker, chrome: 'readonly' } },
  },
  {
    files: ['**/*.mjs', 'eslint.config.js'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['tests/*.test.mjs'],
    languageOptions: { globals: { chrome: 'readonly' } },
  },
];
