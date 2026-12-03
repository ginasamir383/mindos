p = 'supabase/functions/daily-briefing/index.ts'
s = open(p).read()

helper = '''
// Models sometimes prepend a greeting ("صباح الخير يا ...،") even when told not
// to. The card already has its own title and the header has its own greeting, so
// strip a leading one instead of showing two different greetings.
const LEADING_GREETING = /^\\s*(?:صباح الخير|مساء الخير|صباح النور|أهلاً|اهلاً|مرحبا|مرحباً|Good morning|Good evening|Hello|Hi)\\b[^،,.:؛\\n]{0,40}[،,.:؛]?\\s*/i;
function stripGreeting(text: string): string {
  return String(text ?? "").replace(LEADING_GREETING, "").trim();
}
'''

anchor = 'serve(async (req) => {'
assert anchor in s
s = s.replace(anchor, helper.strip() + '\n\n' + anchor, 1)

old = '      const briefing = content!;'
new = '''      if (content && typeof (content as { summary?: unknown }).summary === "string") {
        const c = content as { summary: string; focus?: string[]; risks?: string[] };
        content = {
          ...c,
          summary: stripGreeting(c.summary),
          focus: (c.focus ?? []).map(stripGreeting),
          risks: (c.risks ?? []).map(stripGreeting),
        } as typeof content;
      }
      const briefing = content!;'''
assert old in s
s = s.replace(old, new, 1)

open(p, 'w').write(s)
print('sanitizer added')
