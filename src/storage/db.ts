import type {
  Account,
  AccountKind,
  AppData,
  AppSettings,
  Category,
  CategoryRole,
  EntryType,
  InvestmentAccount,
  InvestmentValueEntry,
  Keyword,
  RecurringExpense,
} from '../types'
import { hasTag, matchingSuggestionForCategory } from '../lib/tags'

const STORAGE_KEY = 'finance-tracker-data-v1'
/** Where unreadable saved data is parked so the app never overwrites it. */
export const RECOVERY_KEY = 'finance-tracker-recovered-data'
/** A copy of the data as it was just before the last Restore, so a restore can be undone. */
export const PRE_RESTORE_KEY = 'finance-tracker-before-restore'

export function newId(): string {
  return crypto.randomUUID()
}

function todayStrLocal(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function defaultCategories(): Category[] {
  const expenseNames = ['Dining', 'Groceries', 'Transport', 'Utilities', 'Rent', 'Entertainment', 'Shopping', 'Health', 'Other']
  const incomeNames = ['Salary', 'Freelance', 'Gift', 'Investment', 'Other']
  const categories: Category[] = []
  for (const name of expenseNames) categories.push({ id: newId(), name, type: 'expense' })
  for (const name of incomeNames) categories.push({ id: newId(), name, type: 'income' })
  return categories
}

function defaultKeywords(categories: Category[]): Keyword[] {
  const findCat = (name: string, type: 'expense' | 'income') =>
    categories.find((c) => c.name === name && c.type === type)!.id

  const map: Array<[string, string, 'expense' | 'income']> = [
    ['lunch', 'Dining', 'expense'],
    ['dinner', 'Dining', 'expense'],
    ['breakfast', 'Dining', 'expense'],
    ['coffee', 'Dining', 'expense'],
    ['restaurant', 'Dining', 'expense'],
    ['takeout', 'Dining', 'expense'],
    ['grocery', 'Groceries', 'expense'],
    ['groceries', 'Groceries', 'expense'],
    ['supermarket', 'Groceries', 'expense'],
    ['uber', 'Transport', 'expense'],
    ['taxi', 'Transport', 'expense'],
    ['gas', 'Transport', 'expense'],
    ['fuel', 'Transport', 'expense'],
    ['bus', 'Transport', 'expense'],
    ['train', 'Transport', 'expense'],
    ['parking', 'Transport', 'expense'],
    ['electric', 'Utilities', 'expense'],
    ['electricity', 'Utilities', 'expense'],
    ['water bill', 'Utilities', 'expense'],
    ['internet', 'Utilities', 'expense'],
    ['phone bill', 'Utilities', 'expense'],
    ['rent', 'Rent', 'expense'],
    ['movie', 'Entertainment', 'expense'],
    ['netflix', 'Entertainment', 'expense'],
    ['spotify', 'Entertainment', 'expense'],
    ['game', 'Entertainment', 'expense'],
    ['shopping', 'Shopping', 'expense'],
    ['clothes', 'Shopping', 'expense'],
    ['amazon', 'Shopping', 'expense'],
    ['pharmacy', 'Health', 'expense'],
    ['doctor', 'Health', 'expense'],
    ['medicine', 'Health', 'expense'],
    ['salary', 'Salary', 'income'],
    ['paycheck', 'Salary', 'income'],
    ['wage', 'Salary', 'income'],
    ['freelance', 'Freelance', 'income'],
    ['gift', 'Gift', 'income'],
  ]

  return map.map(([keyword, catName, type]) => ({
    id: newId(),
    keyword,
    categoryId: findCat(catName, type),
    type,
  }))
}

/** Categories the app creates for itself, found by role so a rename never breaks the link. */
const ROLE_CATEGORIES: Array<{ role: CategoryRole; name: string; type: EntryType }> = [
  { role: 'loan-interest', name: 'Loan interest', type: 'income' },
  { role: 'dividends', name: 'Dividends', type: 'income' },
  { role: 'invest-fees', name: 'Investment fees', type: 'expense' },
  { role: 'card-bill', name: 'Credit card bill', type: 'expense' },
]

/** Idempotent: adds any built-in category that isn't present yet, and never touches existing ones. */
function ensureRoleCategories(categories: Category[]): Category[] {
  const missing = ROLE_CATEGORIES.filter((r) => !categories.some((c) => c.role === r.role))
  if (missing.length === 0) return categories
  return [...categories, ...missing.map((r) => ({ id: newId(), name: r.name, type: r.type, role: r.role }))]
}

/** Singapore shortcuts for the quick log. Each is added only if its category exists by name. */
const SG_KEYWORDS: Array<[string, string]> = [
  ['grab', 'Transport'],
  ['gojek', 'Transport'],
  ['mrt', 'Transport'],
  ['ezlink', 'Transport'],
  ['hawker', 'Dining'],
  ['kopi', 'Dining'],
  ['foodpanda', 'Dining'],
  ['ntuc', 'Groceries'],
  ['fairprice', 'Groceries'],
  ['sheng siong', 'Groceries'],
  ['cold storage', 'Groceries'],
  ['shopee', 'Shopping'],
  ['lazada', 'Shopping'],
  ['taobao', 'Shopping'],
  ['singtel', 'Utilities'],
  ['sp bill', 'Utilities'],
]

/**
 * One-time: adds the Singapore keyword pack. Runs once per device (flag in settings), so a keyword
 * the user later deletes is never brought back, and an existing keyword is never changed.
 */
function addSgKeywords(keywords: Keyword[], categories: Category[], settings: AppSettings): { keywords: Keyword[]; settings: AppSettings } {
  if (settings.sgKeywordsAdded) return { keywords, settings }
  const added: Keyword[] = []
  for (const [keyword, catName] of SG_KEYWORDS) {
    if (keywords.some((k) => k.keyword === keyword)) continue
    const cat = categories.find((c) => c.type === 'expense' && !c.archived && c.name.toLowerCase() === catName.toLowerCase())
    if (!cat) continue
    added.push({ id: newId(), keyword, categoryId: cat.id, type: 'expense' })
  }
  return { keywords: [...keywords, ...added], settings: { ...settings, sgKeywordsAdded: true } }
}

function defaultData(): AppData {
  const categories = ensureRoleCategories(defaultCategories())
  const sg = addSgKeywords(defaultKeywords(categories), categories, {})
  return {
    categories,
    keywords: sg.keywords,
    accounts: [],
    recurringExpenses: [],
    transactions: [],
    investmentAccounts: [],
    investmentTransactions: [],
    investmentValues: [],
    loans: [],
    loanTransactions: [],
    settings: sg.settings,
  }
}

interface LegacyFixedItem {
  id: string
  name: string
  amount: number
  categoryId: string
  type: 'expense' | 'income'
}

/** One-time migration: the old boolean isInvestment flag was replaced by a free-form tags list. */
function migrateAccountTags(accounts: Account[]): Account[] {
  return accounts.map((a) => {
    const legacy = a as Account & { isInvestment?: boolean }
    if (legacy.isInvestment === undefined) return a
    const tags = legacy.tags ?? []
    const nextTags = legacy.isInvestment && !tags.includes('invest') ? [...tags, 'invest'] : tags
    const { isInvestment, ...rest } = legacy
    void isInvestment
    return { ...rest, tags: nextTags }
  })
}

/**
 * One-time migration: how an account's spend was counted used to be inferred from the "invest" tag
 * plus an excludeFromCashFlow switch. It's now an explicit kind. Derive it once from whatever the
 * account was relying on, then drop the dead field. An explicit kind already set always wins.
 */
function migrateAccountKind(accounts: Account[]): Account[] {
  return accounts.map((a) => {
    const legacy = a as Partial<Account> & { excludeFromCashFlow?: boolean }
    const { excludeFromCashFlow, ...rest } = legacy
    if (rest.kind) return rest as Account
    const kind: AccountKind = hasTag(rest, 'invest') ? 'invest' : excludeFromCashFlow === true ? 'card' : 'cash'
    return { ...rest, kind } as Account
  })
}

/**
 * One-time migration: recurring expenses used to auto-route to whichever account was tagged "recur".
 * That's now an explicit setting. Inherit it when the old convention was unambiguous.
 */
function migrateDefaultRecurringAccount(settings: AppSettings, accounts: Account[]): AppSettings {
  if (settings.defaultRecurringAccountId !== undefined) return settings
  const tagged = accounts.filter((a) => !a.archived && hasTag(a, 'recur'))
  return tagged.length === 1 ? { ...settings, defaultRecurringAccountId: tagged[0].id } : settings
}

/**
 * One-time migration: a portfolio's worth used to be one overwritable number. It's now a dated log,
 * so the surviving number becomes the log's first entry, dated today — which is what that field
 * always meant — and the dead field is dropped. Edit or delete that entry if the date is wrong.
 */
function migrateCurrentValueToLog(
  accounts: InvestmentAccount[],
  values: InvestmentValueEntry[],
): { accounts: InvestmentAccount[]; values: InvestmentValueEntry[] } {
  const seeded: InvestmentValueEntry[] = []
  const migrated = accounts.map((a) => {
    if (a.currentValue === undefined) return a
    const { currentValue, ...rest } = a
    if (!values.some((v) => v.accountId === a.id)) {
      seeded.push({ id: newId(), accountId: a.id, date: todayStrLocal(), value: currentValue, createdAt: Date.now() })
    }
    return rest
  })
  return { accounts: migrated, values: seeded.length ? [...values, ...seeded] : values }
}

/** One-time migration: the old "Fixed items" panel was replaced by Recurring items with a schedule. */
function migrateFixedItems(legacyFixedItems: unknown, existingRecurring: RecurringExpense[]): RecurringExpense[] {
  if (!Array.isArray(legacyFixedItems) || legacyFixedItems.length === 0) return existingRecurring
  const today = todayStrLocal()
  const migrated: RecurringExpense[] = legacyFixedItems
    .filter((f): f is LegacyFixedItem => f && typeof f === 'object' && typeof f.id === 'string')
    .map((f) => ({
      id: newId(),
      name: f.name,
      amount: f.amount,
      categoryId: f.categoryId,
      type: f.type,
      frequency: 'monthly',
      interval: 1,
      startDate: today,
    }))
  return [...existingRecurring, ...migrated]
}

/**
 * Backfill: a recurring item whose category name matches a known tag suggestion (e.g. "Insurance")
 * gets that tag if it doesn't already have it — so picking the category alone is enough, past or
 * future. Never removes a tag, so a manual override still sticks.
 */
function syncRecurringCategoryTags(items: RecurringExpense[], categories: Category[]): RecurringExpense[] {
  return items.map((item) => {
    const catName = categories.find((c) => c.id === item.categoryId)?.name
    const derived = catName ? matchingSuggestionForCategory(catName) : undefined
    if (!derived) return item
    const currentTags = item.tags ?? []
    if (currentTags.some((t) => t.toLowerCase() === derived)) return item
    return { ...item, tags: [...currentTags, derived] }
  })
}

export function loadData(): AppData {
  const raw = localStorage.getItem(STORAGE_KEY)
  if (!raw) return defaultData()
  try {
    const parsed = JSON.parse(raw) as Partial<AppData> & { fixedItems?: unknown }
    const categories = ensureRoleCategories(parsed.categories ?? [])
    const recurringExpenses = migrateFixedItems(parsed.fixedItems, parsed.recurringExpenses ?? [])
    const accounts = migrateAccountKind(migrateAccountTags(parsed.accounts ?? []))
    const portfolios = migrateCurrentValueToLog(parsed.investmentAccounts ?? [], parsed.investmentValues ?? [])
    const sg = addSgKeywords(parsed.keywords ?? [], categories, parsed.settings ?? {})
    return {
      categories,
      keywords: sg.keywords,
      accounts,
      recurringExpenses: syncRecurringCategoryTags(recurringExpenses, categories),
      transactions: parsed.transactions ?? [],
      investmentAccounts: portfolios.accounts,
      investmentTransactions: parsed.investmentTransactions ?? [],
      investmentValues: portfolios.values,
      loans: parsed.loans ?? [],
      loanTransactions: parsed.loanTransactions ?? [],
      settings: migrateDefaultRecurringAccount(sg.settings, accounts),
    }
  } catch {
    // The saved data can't be read. Park the raw text somewhere safe BEFORE the app starts fresh,
    // because the fresh (empty) data is saved straight away and would otherwise overwrite it.
    // An earlier parked copy is never replaced.
    try {
      if (!localStorage.getItem(RECOVERY_KEY)) localStorage.setItem(RECOVERY_KEY, raw)
    } catch {
      // Storage is full or blocked — nothing more can be done here; the banner still shows.
    }
    return defaultData()
  }
}

/** The unreadable data parked by loadData, if any. */
export function getRecoveredRaw(): string | null {
  return localStorage.getItem(RECOVERY_KEY)
}

export function clearRecoveredRaw(): void {
  localStorage.removeItem(RECOVERY_KEY)
}

let saveFailureShown = false

export function saveData(data: AppData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    // Usually storage is full. Say so once rather than silently losing every new entry.
    if (!saveFailureShown) {
      saveFailureShown = true
      alert("Couldn't save — your phone's storage for this app is full or blocked. Tap Backup now so nothing is lost.")
    }
  }
}

/** Asks the browser not to clear this app's storage when the phone runs low. Harmless if refused. */
export function requestPersistentStorage(): void {
  try {
    void navigator.storage?.persist?.()
  } catch {
    // Not supported — nothing to do.
  }
}
