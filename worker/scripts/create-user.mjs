import { createInterface } from 'node:readline/promises'
import { emitKeypressEvents } from 'node:readline'
import { stdin, stdout } from 'node:process'
import { randomUUID } from 'node:crypto'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { hashPassword } from 'better-auth/crypto'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const options = process.argv.slice(2)
const remote = options.includes('--remote')
if (options.some(arg => arg !== '--remote') || options.filter(arg => arg === '--remote').length > 1) {
  console.error('Usage: npm run user:create [-- --remote]')
  process.exit(1)
}
const ask = createInterface({ input: stdin, output: stdout })
const name = (await ask.question('Full name: ')).trim()
const email = (await ask.question('Email: ')).trim().toLowerCase()
ask.close()
if (!name || name.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
  console.error('Invalid name or email.'); process.exit(1)
}
if (!stdin.isTTY || !stdin.setRawMode) {
  console.error('Run this in an interactive terminal so the password can be entered without echoing.'); process.exit(1)
}
async function hiddenPrompt(label) {
  stdout.write(label)
  emitKeypressEvents(stdin)
  stdin.setRawMode(true)
  stdin.resume()
  let value = ''
  try {
    return await new Promise((done, reject) => {
      const onKey = (str, key) => {
        if (key?.ctrl && key.name === 'c') { cleanup(); reject(new Error('Cancelled')) }
        else if (key?.name === 'return' || key?.name === 'enter') { cleanup(); stdout.write('\n'); done(value) }
        else if (key?.name === 'backspace') value = value.slice(0, -1)
        else if (str && !key?.ctrl && !key?.meta && str >= ' ') value += str
      }
      const cleanup = () => stdin.off('keypress', onKey)
      stdin.on('keypress', onKey)
    })
  } finally { stdin.setRawMode(false); stdin.pause() }
}
let password
try {
  password = await hiddenPrompt('Password (hidden): ')
  const confirm = await hiddenPrompt('Confirm password (hidden): ')
  if (password !== confirm) throw new Error('Passwords do not match')
  if (password.length < 8 || password.length > 128) throw new Error('Password must be 8 to 128 characters')
} catch (error) { console.error(error.message); process.exit(1) }
const approval = createInterface({ input: stdin, output: stdout })
const target = remote ? 'LIVE production D1' : 'LOCAL development D1'
const confirmation = await approval.question(`Create ${email} in ${target}? Type CREATE to continue: `)
approval.close()
if (confirmation !== 'CREATE') { console.log('Cancelled.'); process.exit(0) }
const hash = await hashPassword(password)
password = undefined
const quote = value => `'${String(value).replaceAll("'", "''")}'`
const userId = randomUUID()
const accountId = randomUUID()
const now = Math.floor(Date.now() / 1000)
const sql = `INSERT INTO "user" (id,name,email,email_verified,created_at,updated_at) VALUES (${quote(userId)},${quote(name)},${quote(email)},0,${now},${now});\nINSERT INTO "account" (id,account_id,provider_id,user_id,password,created_at,updated_at) VALUES (${quote(accountId)},${quote(userId)},'credential',${quote(userId)},${quote(hash)},${now},${now});\n`
const dir = await mkdtemp(join(tmpdir(), 'nexus-create-user-'))
const file = join(dir, 'create-user.sql')
try {
  await writeFile(file, sql, { mode: 0o600, flag: 'wx' })
  const wrangler = join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js')
  const args = [wrangler, 'd1', 'execute', 'nexus-db', remote ? '--remote' : '--local', `--file=${file}`, '--config', join(root, 'wrangler.jsonc')]
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error('Database command failed. No success claimed; check database before retrying.')
  console.log(`Created ${email} in ${target}.`)
} finally { await rm(dir, { recursive: true, force: true }) }
