import { spawnSync } from 'node:child_process';

const [username, location] = process.argv.slice(2);
if (!username || !/^[a-z0-9_]{3,30}$/.test(username) || !['local','remote'].includes(location)) {
  console.error('Usage: npm run admin -- EXISTING_USERNAME local|remote');
  process.exit(1);
}
// Run only after the owner confirms that this existing account is theirs.
const sql = `UPDATE users SET role='admin' WHERE username='${username}'; SELECT username,role FROM users WHERE username='${username}';`;
const result = spawnSync('npx', ['wrangler','d1','execute','sci-hand','--'+location,'--command',sql], {stdio:'inherit'});
process.exit(result.status ?? 1);
