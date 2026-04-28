import js from '@eslint/js';
import prettierConfig from 'eslint-config-prettier';
import zodPlugin from 'eslint-plugin-zod';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
	{
		ignores: ['**/dist/**', '**/build/**', '**/coverage/**', '**/node_modules/**', '**/*.config.*','worker-configuration.d.ts'],
	},
	{
		files: ['**/*.{js,mjs,cjs}'],
		extends: [js.configs.recommended],
		languageOptions: {
			globals: globals.node,
		},
	},
	{
		files: ['**/*.{ts,tsx}'],
		extends: [js.configs.recommended, ...tseslint.configs.recommendedTypeChecked, ...tseslint.configs.stylisticTypeChecked],
		languageOptions: {
			globals: {
				...globals.node,
			},
			parserOptions: {
				projectService: {
					allowDefaultProject: ['*.config.{ts,js}'],
				},
				tsconfigRootDir: import.meta.dirname,
			},
		},
	},
	zodPlugin.configs.recommended,
	prettierConfig,
);
