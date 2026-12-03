import re

p = 'supabase/functions/daily-briefing/index.ts'
s = open(p).read()

old_en_start = '? `Write a short morning briefing for '
new_en = ('? `Write a short daily briefing using ONLY these facts. '
          'Do not open with a greeting or the user\\\'s name and do not mention the time of day; '
          'start directly with the content. Reply with strict JSON: '
          '{"summary": string, "focus": string[], "risks": string[]}. '
          'summary is 1-2 sentences, focus has at most 3 short action items, '
          'risks at most 3 short lines (empty array when none). Facts: ')

idx = s.find(old_en_start)
assert idx != -1, 'english prompt not found'
end = s.find('${JSON.stringify(facts)}`', idx)
assert end != -1
s = s[:idx] + new_en + s[end:]

ar_old = ': `اكتبي ملخص صباح قصير لـ'
i2 = s.find(ar_old)
assert i2 != -1, 'arabic prompt not found'
j2 = s.find('باستخدام هذه الحقائق فقط، بصيغة المؤنث وبالعربية.', i2)
assert j2 != -1
s = s[:i2] + (': `اكتبي ملخصاً موجزاً لليوم باستخدام هذه الحقائق فقط، '
              'بصيغة المؤنث وبالعربية، من غير أي تحية ومن غير ذكر الاسم أو وقت اليوم؛ '
              'ابدئي بالمحتوى مباشرة.') + s[j2 + len('باستخدام هذه الحقائق فقط، بصيغة المؤنث وبالعربية.'):]

open(p, 'w').write(s)
print('briefing prompt patched')
