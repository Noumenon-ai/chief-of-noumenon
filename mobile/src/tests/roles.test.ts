import { roleText, roleMessages } from '../lib/role-messages';
declare const __dirname: string;
const { readFileSync } = jest.requireActual<{ readFileSync(path: string, encoding: string): string }>('fs');
const { resolve } = jest.requireActual<{ resolve(...paths: string[]): string }>('path');

test('standing job text uses the shared catalog and fills counts', () => {
  expect(roleText('roles.counts', {open:3, waiting:1})).toBe('3 open to-dos · 1 waiting for you');
  const catalog = readFileSync(resolve(__dirname, '../../../frontend/lib/locales/roles.ts'), 'utf8');
  for (const key of Object.keys(roleMessages)) expect(catalog).toContain(JSON.stringify(key));
});
