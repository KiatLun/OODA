/* The contract checker's command line (tools/check-contract.ts), apart so it can be tested on its own.

   npm hands the script whatever follows `--`. Windows PowerShell 5.1 drops a bare `--` before npm sees it (npm.ps1
   passes on $args, and PowerShell keeps `--` for itself), so there npm keeps the options as its own settings and
   hands them to the script as npm_config_<name> instead: a switch as "true" ("" for --no-<name>), --token=<t> with its
   value, a repeated option joined with blank lines. Read from there, they work all the same. --token <t> with a space
   comes apart, though: npm keeps --token as a switch and passes <t> on as a loose argument, which would be taken for
   the base URL, so that is refused with what to write instead. */

export interface CheckArgs {
  base: string
  mock: boolean
  sample: boolean
  token: string
  headers: Record<string, string>
  origin?: string
  credentials: boolean
  /** a folder of CSV files to check, served by the mock API in place of an API */
  data?: string
}
export type Parsed = { ok: true; args: CheckArgs } | { ok: false; error: string }

export const HELP = `Usage: npm run check:contract -- [base URL] [--sample] [--token=<t>] [--header="Name: value"] [--origin=<url> [--credentials]]
       npm run check:contract -- --data=<folder of CSV files> [--sample]
       npm run check:mock
The base URL defaults to http://localhost:8080/api/v1 (or OA_API_URL). See tools/check-contract.ts for what each option does.`

const VALUED = ['--token', '--header', '--origin', '--data'],
  KNOWN = [...VALUED, '--sample', '--mock', '--credentials']

export function parseArgs(
  raw: readonly string[],
  env: Record<string, string | undefined> = {}
): Parsed {
  const bad = (error: string): Parsed => ({ ok: false, error })
  // --name=value is --name value
  const argv = raw.flatMap((a) => {
    const m = /^(--[a-z]+)=([\s\S]*)$/.exec(a)
    return m ? [m[1], m[2]] : [a]
  })
  for (const [i, a] of argv.entries()) {
    if (a.startsWith('-') && !KNOWN.includes(a) && !VALUED.includes(argv[i - 1]))
      return bad(`Unknown option ${a}.`)
    if (VALUED.includes(a) && (i + 1 >= argv.length || argv[i + 1].startsWith('--')))
      return bad(`${a} needs a value.`)
  }
  // what npm kept for itself, for an option that is not on the command line
  const kept = (k: string) => (argv.includes(k) ? undefined : env['npm_config_' + k.slice(2)])
  for (const k of VALUED) {
    if (kept(k) === 'true')
      return bad(
        `npm took ${k} for itself and passed its value on as a separate argument, as it does when Windows PowerShell drops the "--" before npm sees it. Write ${k}=<value>, with "=", or put the separator in quotes: npm run check:contract '--' …`
      )
  }
  const on = (k: string) => argv.includes(k) || !['', 'false', undefined].includes(kept(k))
  const vals = (k: string) => {
    const own = argv.flatMap((a, i) => (a === k ? [argv[i + 1]] : []))
    return own.length ? own : (kept(k) ?? '').split(/\n+/).filter(Boolean)
  }
  const val = (k: string): string | undefined => vals(k)[0]
  const loose = argv.filter((a, i) => !a.startsWith('-') && !VALUED.includes(argv[i - 1]))

  const headers: Record<string, string> = {}
  for (const h of vals('--header')) {
    const i = h.indexOf(':')
    if (i <= 0) return bad(`--header "${h}": write it as "Name: value".`)
    headers[h.slice(0, i).trim()] = h.slice(i + 1).trim()
  }
  const mock = on('--mock')
  if (mock && loose.length) return bad('--mock checks the mock API: leave out the base URL.')
  const data = val('--data')
  if (data && (mock || loose.length))
    return bad('--data checks a folder of CSV files: leave out the base URL and --mock.')
  if (loose.length > 1) return bad(`One base URL only, not ${loose.length}: ${loose.join(' ')}`)
  if (on('--credentials') && !val('--origin')) return bad('--credentials goes with --origin.')
  return {
    ok: true,
    args: {
      base: loose[0] || env.OA_API_URL || 'http://localhost:8080/api/v1',
      mock,
      sample: mock || on('--sample'),
      token: val('--token') ?? env.OA_API_TOKEN ?? '',
      headers,
      origin: val('--origin'),
      credentials: on('--credentials'),
      data,
    },
  }
}
