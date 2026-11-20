# Gemini Web/App Prompt Template — KrillionClone Daily Pack Generator

Copy and paste the prompt below into the Gemini web app or mobile app using your existing subscription. Save the resulting JSON into `data/dives.json` and run `npm run seed` to load it into your local SQLite database.

---

```text
Generate 7 days of daily dives for a trivia/word-association game called KrillionClone, starting from YYYY-MM-DD (Day #129).

Output ONLY valid JSON matching this exact TypeScript shape (no markdown fences, no commentary):

{
  "dives": [
    {
      "date": "YYYY-MM-DD",
      "dayNumber": 129,
      "prompts": [
        {
          "roundIndex": 0,
          "category": "Geography | Movies | Music | Science | Food | Pop Culture | Animals",
          "text": "Name a...",
          "answers": [
            { "canonical": "Display Name", "aliases": ["alt spelling", "abbr"], "tier": "plankton" }
          ]
        }
      ]
    }
  ]
}

Rules for each day:
1. Exactly 7 prompts per day (`roundIndex` 0 through 6), covering diverse categories with clear, unambiguous constraints (e.g., "Name a country with the letter P in its name", "Name a movie released before 2010 with 1,000+ IMDb votes").
2. For EACH prompt, generate 50 to 80 valid answers distributed across these exact 6 `tier` values:
   - "plankton" (5-8 answers): The most obvious answers everyone blurts out first.
   - "tooclever" (4-6 answers): Cliché "trying to be clever" picks that many trivia players reach for.
   - "schooler" (15-20 answers): Solid, well-known mid-tier answers.
   - "rare" (15-20 answers): Genuinely uncommon but clearly valid answers.
   - "deepcut" (8-12 answers): True obscurity; valid but few people think of them.
   - "krillion" (2-3 answers): The designated trench-floor gems—completely valid, ultra-obscure.
3. Include common abbreviations, alternate spellings, and short forms in `aliases` (e.g. `["usa", "us", "united states of america"]`).
4. Every answer MUST strictly satisfy the prompt's constraints. Do not include duplicate canonicals within the same prompt.
```
