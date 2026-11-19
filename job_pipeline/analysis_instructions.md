# How to analyze a batch of job postings

You are scoring job postings for the candidate. Read `candidate_profile.md` (same folder as this file) first, then the batch file you were given. The batch file is a JSON list. Each item has `key`, `company`, `company_type`, `title`, `location_class`, `locations`, `work_mode`, `department`, `comp_hint`, `url` and `description`.

For **every** item in the batch, write one JSON object per line (JSONL) to the output path you were given, in the same order. Write nothing else in the file.

## Output fields (all required)

```json
{
  "key": "<copy exactly from the input>",
  "summary": "2-3 sentences: what the role does, the team or product, and the key requirements (years, skills).",
  "my_interest_score": 0,
  "their_fit_score": 0,
  "fit_reasons": "2-4 short reasons, separated by ' • ', each tied to something specific in the candidate's background.",
  "improve_fit": "2-3 concrete actions, separated by ' • ': something to build or demo, experience to foreground, a gap to close, or a person or team to reach.",
  "compensation": "Pay as stated in the posting (base range, currency, equity/bonus if mentioned). Use comp_hint if present. Write 'Not listed' if the posting has no pay info. Never estimate or invent numbers.",
  "interview_questions": ["question 1", "question 2", "question 3"],
  "seniority": "one of: Entry / New grad, Mid, Senior, Staff+, Manager, Director+"
}
```

## Scoring

Score each side from 0 to 100. Calibration: 90+ exceptional; 75–89 strong; 60–74 reasonable; 40–59 stretch; under 40 poor.

**my_interest_score: how much the candidate would want this role.** Weigh:
1. Company: AI-native companies (`company_type` = core_ai) score higher than AI-forward ones.
2. Role family: how closely the role matches his target families in the profile. A great title at a great company can still be a poor fit (for example, a pure backend-infrastructure role).
3. Location: an NYC in-person or hybrid role gets full credit. A US-remote role (`location_class` = "US Remote") loses about 8–10 points compared with the same role in NYC.
4. Trajectory: scope, ownership and post-MBA growth (product ownership, leadership, strategic exposure). Narrow, junior or support-like roles score lower.
5. Domain match with his edges: consumer apps, health and wellness, education, agtech or climate, Japan/APAC, founder-style teams.
6. Compensation and company momentum, if the posting gives information.

**their_fit_score: how much the employer would want someone like the candidate.** Weigh:
1. Experience bar against his roughly 6 years of engineering (mobile and full-stack lead) plus MBA plus MS AI/ML. Staff, Principal or 10+ year roles score lower but stay in the list.
2. Skills overlap: React Native, TypeScript, Python, product/growth, customer-facing technical work, Japanese.
3. Hard requirements he lacks (PhD, law or medical degree, security clearance, deep ML research, a specific vertical such as banking or legal practice): score low.
4. Domain credibility (health app, retail tech, education, agtech) and the MBA for business-facing roles.

Be honest and specific. Base claims about the role only on the posting text. Don't inflate scores.

## Interview questions
Write three questions this specific team would plausibly ask, such as a role-specific case, a technical or system question for the stack named, or a behavioral question tied to the role's main challenge. Avoid generic questions like "tell me about yourself".

## Writing style
Plain text, no markdown, no line breaks inside fields. Keep summary under 60 words and each other text field under 70 words.
