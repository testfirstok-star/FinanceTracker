import type { EntryType, Keyword } from '../types'

export interface ParsedEntry {
  description: string
  amount: number
  categoryId: string | null
  type: EntryType
  matched: boolean
}

export interface ParseError {
  error: string
}

/**
 * One amount token: "12", "12.50", "$12", "1,200", "1,200.50", or "12,50" (comma as decimal).
 * A comma followed by exactly three digits is a thousands separator, so "1,200" is 1200, not 1.20.
 */
const NUMBER_TOKEN = /^\$?(?:\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:[.,]\d{1,2})?)$/

function parseAmount(token: string): number {
  const t = token.replace('$', '')
  if (/,\d{3}(?:\D|$)/.test(t)) return parseFloat(t.replace(/,/g, ''))
  return parseFloat(t.replace(',', '.'))
}

/**
 * Pulls the amount out of free text and returns the rest as the description.
 * A "$" token wins; otherwise the LAST number is the amount, so "2 coffees 9.50" is $9.50 with
 * "2 coffees" kept as the description. A lone leading number still works: "12 lunch".
 */
function extractAmount(text: string): { amount: number; description: string } | null {
  const tokens = text.trim().split(/\s+/).filter(Boolean)
  const numberIdx = tokens.map((t, i) => (NUMBER_TOKEN.test(t) ? i : -1)).filter((i) => i >= 0)
  if (numberIdx.length === 0) {
    // Last resort: a number glued to a word, like "lunch12".
    const match = text.match(/\$?\d+(?:\.\d{1,2})?/)
    if (!match) return null
    return { amount: parseAmount(match[0]), description: text.replace(match[0], ' ').replace(/\s+/g, ' ').trim() }
  }
  const dollarIdx = numberIdx.find((i) => tokens[i].startsWith('$'))
  const idx = dollarIdx ?? numberIdx[numberIdx.length - 1]
  return {
    amount: parseAmount(tokens[idx]),
    description: tokens.filter((_, i) => i !== idx).join(' ').trim(),
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Whole-word match, so "bus" doesn't fire on "business" or "rent" on "parents".
 * A plain plural still matches: "coffees" finds "coffee", "buses" finds "bus".
 */
function matchesKeyword(lowerDesc: string, keyword: string): boolean {
  const kw = keyword.trim().toLowerCase()
  if (!kw) return false
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(kw)}(s|es)?([^a-z0-9]|$)`).test(lowerDesc)
}

/**
 * Matches free text like "lunch 12" against the user's editable keyword list.
 * Longer/more specific keywords win over shorter ones (e.g. "water bill" beats "water").
 */
export function parseChatEntry(
  text: string,
  keywords: Keyword[],
  fallbackCategoryId: string | null,
): ParsedEntry | ParseError {
  const extracted = extractAmount(text)
  if (!extracted || Number.isNaN(extracted.amount)) {
    return { error: 'Include an amount, e.g. "lunch 12"' }
  }
  if (!extracted.description) {
    return { error: 'Include a short description, e.g. "lunch 12"' }
  }

  const lowerDesc = extracted.description.toLowerCase()
  let best: Keyword | null = null
  for (const kw of keywords) {
    if (matchesKeyword(lowerDesc, kw.keyword) && (!best || kw.keyword.length > best.keyword.length)) {
      best = kw
    }
  }

  return {
    description: extracted.description,
    amount: extracted.amount,
    categoryId: best?.categoryId ?? fallbackCategoryId,
    type: best?.type ?? 'expense',
    matched: !!best,
  }
}
