import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['node_modules/', '**/dist/', 'data/', 'submission/'] },
  ...tseslint.configs.recommended,
  {
    // Agents and attackers are untrusted. They may only act through the signed door,
    // so they can't import the code that reads or writes the database.
    files: ['src/agents/**/*.ts', 'src/attacks/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['node:sqlite', '**/db.ts', '**/records.ts', '**/actions.ts', '**/reputation.ts', '**/door.ts', '**/world.ts', '**/run-attack.ts', '**/control.ts', '**/activity.ts', '**/stage.ts'],
              message: 'Untrusted code must go through network.receive().',
            },
          ],
        },
      ],
    },
  },
);
