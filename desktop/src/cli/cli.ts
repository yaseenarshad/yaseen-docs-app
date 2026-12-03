/**
 * `yaseendocs` (YAZ-1617 🔒 D1, D4, D5): the door an agent uses to work with a page from the
 * shell — its comments, and its id and the ids it points at (YAZ-2293) — to read the app's
 * list of vaults (YAZ-2556 🔒 D2), and to make a page or find the day's daily page by the app's own
 * rules (YAZ-4269: `main/pages/`). Plain Node — this module and its entry never import
 * `electron`; the packaged shim runs it under `ELECTRON_RUN_AS_NODE=1` with the app's own binary
 * (VS Code's `code` pattern).
 *
 * It writes through the SAME `shared/comments.ts` the block uses, guarded the same way as the
 * renderer's `transformFile` (YAZ-1472 🔒 D8): fresh bytes, `expectedMtime`, one retry on
 * CONFLICT. `readFile` / `writeFile` from `main/fs/file` are Electron-free and already do the
 * atomic tmp+rename and the mtime check, so nothing is reimplemented here.
 *
 * `HELP` IS the contract: it is the only documentation an agent reads, so its wording is UI copy.
 */
import { isAutomationCommand, runAutomation } from './automation'
import { BOARD_FLAGS, BOARD_SWITCHES, BoardUsageError, boardCommand } from './boardCommands'
import { CardUsageError, cardArchive, cardEdit, cardExtract, cardInline } from './cardCommands'
import { onlyFlags as checkFlags, sectionPlace, str, transformOnDisk } from './cliShared'
import { execFile } from 'node:child_process'
import { statSync } from 'node:fs'
import { readFile as readRaw, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import {
  addComment,
  deleteComment,
  editComment,
  newCommentId,
  nowIso,
  ownedBy,
  readComments,
  setResolved,
  threadsOf,
  type PageComment,
} from '@shared/comments'
import { alsoIn } from '@shared/alsoIn'
import { dailyPageName } from '@shared/dailyPage'
import { buildDocsLink, fileLink, isSafeRelPath, isValidItemId, type DocsItemRef, type DocsLinkTarget, type DocsVaultRef } from '@shared/links'
import type { FoundPage } from '@shared/pageBirth'
import { newestFile } from '@shared/settingsSync'
import { folderBlocks } from '@shared/folderValues'
import { parseFrontmatter, splitFrontmatter } from '@shared/frontmatter'
import { PAGE_ID_KEY, canonicalPageId, isNumberId, isPageId, vaultPageId } from '@shared/pageId'
import { keyFold } from '@shared/propertyKeys'
import { cardBlock, cardIdOf, cardTime, cardTitleOf, changeCard, isCardPropertyName, pageCards, withCardNext, withCardNoTitle, withCardProperty, withCardTitle, type CardLine, type CardPropertyScalar, type CardPropertyValue } from '@shared/cardLine'
import { inLineEnds, withLf } from '@shared/lineEnds'
import { cardQueue, cardState } from '@shared/cardSchedule'
import { cardFileContent, cardFileName, isCardFileContent } from '@shared/cardFileFormat'
import { CARD_SKILL_START_PAGE, cardSkillFolder } from '@shared/cardSkillFolder'
import { makeCardResolver } from '@shared/cardLinks'
import { isSkipped } from '@shared/fileKind'
import { REVIEW_SETTINGS_FILE, sanitizeReviewSettings, type ReviewSettings } from '@shared/reviews'
import { AGENT_HANDLE, VAULT_CONFIG_DIR, defaultAppState, isFolderSettingsPath, listVaults, type AppState, type IndexRecord, type SettingsState } from '@shared/types'
import { makeResolver } from '@shared/linkResolver'
import { mentionsOf } from '@shared/mentions'
import { CARD_SKILL_DIR } from '../main/cardSkill'
import { BridgeFailure, fsCall, requireMarkdownFile } from '../main/fs/fsUtils'
import { createFile } from '../main/fs/create'
import { readFile } from '../main/fs/file'
import { repoOfRemote } from '../main/git/repoOfRemote'
import { dailyPage, vaultDailySettings } from '../main/pages/daily'
import { readVaultSettingsFile, vaultNewPlacesSettings, vaultRootOf } from '../main/vaultSettingsRead'
import { newPage } from '../main/pages/page'
import { otherMacFiles } from '../main/settingsFiles'
import { mergeFolderSettings, parseState } from '../main/store'
import { STATE_FILE, userDataDir } from '../main/userData'
import { giveId, nextId, readPage } from '../main/vaultIndex/idSweep'
import { idVault, macId, mintIds, vaultIds } from '../main/vaultIndex/mint'
import { scanAll } from '../main/vaultIndex/reconcile'
import { fileTitle } from '@shared/indexRecord'
import { scanFile, walk } from '../main/vaultIndex/scan'

export interface Io {
  /** The whole of stdin, for `--body -`. */
  stdin(): Promise<string>
  stdout(text: string): void
  stderr(text: string): void
  /** Hands a `yaseendocs://` link to the system, as a click on it would (D10). */
  open?(link: string): Promise<void>
}

export const USAGE = `usage:
  yaseendocs comment  <page.md> --body <text | -> [--title <one line>] [--reply-to <comment>] [--by <name>]
  yaseendocs comments <page.md | folder> [--open] [--json]
  yaseendocs edit     <page.md> <comment> --body <text | -> [--title <one line>] [--by <name>]
  yaseendocs delete   <page.md> <comment> [--by <name>]
  yaseendocs resolve  <page.md> <comment> [--reopen] [--by <name>]
  yaseendocs id       <page.md>
  yaseendocs link     <path> [--card <id>] [--drawing <n>] [--line <n>] [--markdown] [--json]
  yaseendocs links    <page.md> [--json]
  yaseendocs mentions <page.md> [--json]
  yaseendocs due      <page.md | folder> [--json]
  yaseendocs card add <page.md> --body <text | -> [--title <text>] [--prop <name>=<value> ...] [--after <heading>] [--hide-title] [--json]
  yaseendocs card new <folder> --title <text> [--body <text | ->] [--prop <name>=<value> ...] [--hide-title] [--json]
  yaseendocs card edit <id> [<folder>] [--title <text>] [--body <text | ->] [--prop <name>=<value> ...] [--remove-prop <name> ...] [--hide-title | --show-title] [--json]
  yaseendocs card archive <id> [<folder>] [--unarchive] [--json]
  yaseendocs card extract <id> [<folder>] [--to <dir>] [--json]
  yaseendocs card inline <id> <page.md> [--force] [--json]
  yaseendocs card next <id> [<folder>] [--off] [--json]
  yaseendocs card guide [--path]
  yaseendocs board new <folder> --title <name> [--kind drawing|diagram] [--json]
  yaseendocs board pictures <file.excalidraw> (--out | --inside) [--folder <dir>] [--json]
  yaseendocs board readonly <file> [--off] [--json]
  yaseendocs board inline <page.md> [--title <text>] [--from <file.excalidraw>] [--after <heading>] [--unlocked] [--trash] [--json]
  yaseendocs board extract <page.md> [--index <n>] [--title <name>] [--to <dir>] [--json]
  yaseendocs vaults   [--json]
  yaseendocs daily    <vault> [--date today | tomorrow | yesterday | YYYY-MM-DD] [--find] [--open] [--json]
  yaseendocs new      <folder> --title <title> [--body <text | ->] [--json]
  yaseendocs open     [--new-window] [--read-only] [--root <repo>] [--line <n>] [<file[:line]> | <dir>]
  yaseendocs navigation open (--root <path> | --roots <JSON> | --workspace <id|name> | --window <id>) [--path <path> ...] [--mode reuse|new] [--tile <preset>] [--read-only]
  yaseendocs window list | move | focus | minimize | close [flags]
  yaseendocs tab activate | close | move [flags]
  yaseendocs app status
  yaseendocs capabilities --json
  yaseendocs --help`

export const HELP = `yaseendocs — a Yaseen Docs page's comments, its id and the ids it points at, the pages that link to it, its cards and the ones due for review, the app's list of vaults, and a new page or the day's daily page, from the shell.

${USAGE}

A comment lives in the page's frontmatter under \`comments:\` — never in the body — and this
command writes it exactly as the app does (id, number, time stamp, order). \`--body -\` reads
the text from stdin, so a long or multi-line comment needs no shell quoting. \`comments\` prints
every thread (\`--json\` for the raw shape). Name a comment by its number as the app shows it —
#3, or #3.1 for a reply — or by its id; a reply to #3 shows as #3.1.

Who wrote it: \`comment\` records \`by: agent\` unless --by says otherwise. Give each agent its own
name (\`--by claude\`), so one agent's comments are not another's. A person who set a profile in
the app's Settings signs with their handle (\`by: yaseen\`); a comment with no \`by\` is a person's
from before. \`edit\` and \`delete\` change only a comment whose \`by\` is the caller's own --by
(\`agent\` when none is given) — anyone else's is edited or deleted in the app. Deleting a comment
deletes its replies.

\`resolve\` marks a comment resolved (\`resolved:\` and \`resolved_by:\` in its entry); \`--reopen\`
opens it again. Any writer may resolve any comment: resolve the comment you acted on. A resolved
parent takes its whole thread out of the open list in the app. \`comments --open\` lists only open
comments; given a folder, \`comments\` lists the comments of every page under it, each page by
its title and path (\`--json\` for the raw shape).

A vault gives its pages IDs only when "Give this vault's pages IDs" is on in the app's Settings
(\`.yaseendocs/ids.json\`). In a vault that does not, a page's name is its file name, and \`id\`
and \`links\` are refused. The next two paragraphs describe a vault that does.

Every page has a permanent id in its frontmatter (\`id: YAZ-12\`: the vault's letters and a
number); a rename or a move never changes it. An old id of 12 characters (\`k3m9x2pq7abc\`) is
still read. A page's title is its \`title:\` line, and the app builds the file name from the title
and the id (\`<kebab-title>-<id>.md\`). A link between pages is written \`[[<id>]]\`, and the app
shows the page's current title in its place. \`id\` prints a page's id — a page that has none, or
an \`id\` some other tool wrote, is given one first, exactly as the app would, and only inside a
vault that gives its pages IDs. \`links\` lists every id on a page — its links, and the
folders it is also in — with the title and path of the page, card or folder that id names now, or
\`(missing)\` (\`--json\` for the raw shape: \`kind\` is \`page\`, \`card\`, \`folder\` or \`missing\`). A card's
path is the file that holds it: its card file, or its page. To find a page from an id, search the vault's file
names for it; a file the app did not name is found by its \`id: <id>\` line.

A page's value for a column is a top-level field of its frontmatter (\`domain: Billing\`), one value per
key, and every folder page that shows the page reads that same field. A column defined in
\`<folder>/.folder.md\` shows on that folder's page and on every folder page below it. Only a column
set to "Separate value for <folder>" keeps that folder's own value under \`in:\`, in the block named
by the folder's id; a folder's id is the \`id\` in \`<folder>/.folder.md\`. \`links\` lists the
folders of those blocks after the links, each by id and the title and path of the folder it names now.

\`mentions\` lists every page and folder that links to a page: the page's Linked mentions in the app, in
a vault with IDs or without. A line is the title and the path of the page, or of the folder with a
\`/\` after it; a link in a folder's page or settings counts for that folder. \`--json\` gives
\`title\`, \`path\` (from the vault's folder) and \`kind\` (\`page\`, \`card\` or \`folder\`; \`card\` is a card file). A link counts as
the app counts it: by id, path, title, file name or alias, in the body or the properties.

A card is a spaced-repetition card inside a page: a \`\`\`card\` fence with its text, and the card
line under it, \`<!-- card: <id>, title "<title>", <time> <answer>, ... -->\`, which holds the card's id, its title and each review.
\`---\` alone on a line splits the front from the back, and \`{{word}}\` hides a word. Only a vault that
gives its pages IDs has cards, and \`due\` and \`card\` are refused in any other.
Every card's title is on its card line, right after its ID: \`title "<title>"\`. A card's text is only its
sides: its first line is part of the question, never its title. A card file's front matter holds only
\`kind: card\`, never a \`title:\`. The title is plain text on one line; in it, write \`\\"\` for a quote,
\`\\\\\` for a backslash and \`\\>\` for \`>\`. A card with no title shows "Untitled card" in its head, and its ID in links.
\`card add\` and \`card new\` write the card line, and the app writes each review. Never change a card line that the
app wrote: it holds the card's ID, its title and its reviews. On a new card that you write by hand, put the line
\`<!-- card: title "<title>" -->\` directly below the closing fence (add \`, notitle\` to hide the title on the
front); the app adds the ID and keeps the rest. With the command, use \`--title\` and \`--hide-title\`.

\`due\` lists the cards due now under a folder (the whole vault for its root), as the app's Inbox
shows them: first the cards up next (see \`card next\`), then the cards due today, most overdue first, then
new cards in the vault's "New cards order" (oldest first, newest first, or random for the day), from the
folders the Inbox picked for new cards when any (all folders when they have none left), as many as its "New cards a day" leaves
for today (all of them when that box is empty). A line is the day it was due (\`next\` for a card up next,
\`new\` for a new card, \`back\` for a card that comes back today: a Forgot, or a new card's first Remembered
(added to today's reviews); it is due now), the card's id, its title (\`title "…"\` on its card line) and its page.
Given a page, \`due\` lists every card on it, each with the day it is next due, \`next\`, \`new\`, \`back\` (it comes back today), or
\`off\` (archived: the app's "Archive card"); \`fix\` after the title marks a card "Fix later" (it has a mistake to fix). The app works the dates out from each card's reviews with FSRS and never writes
them, so this is the place to read them. \`--json\` gives \`id\`, \`page\`, \`title\`, \`due\` (ISO time), \`isNew\`, \`next\` and \`comesBack\` (and \`off\` for a page, and \`fix: true\` for a card marked Fix later), and \`cardFile: true\` for a card that lives in a card file.

\`card add\` adds a card to a page, with a new id from the vault's counter, as the app gives one:
\`--body\` (\`--body -\` for stdin) is the card's text, its sides only, and \`--title\` (one line) its title, written
on its card line as \`title "<text>"\`: what the app and a \`[[<card id>]]\` link to the card show. It goes at the end of
the page, or with \`--after\` at the end of that heading's section (the heading's text, without the \`#\`
marks; case does not count). It prints \`added <id> to <page>\`; \`--json\` gives \`id\`, \`page\` and \`title\`. A card file is refused:
"This is a card file. Use \`card new\`."

A card has its own properties, as a page has (tags, level, source…): on its card line, never in the page's
properties, in a card in a page and a card file alike: \`tags "europe" "capitals", level "A2"\`. \`card add\` and \`card new\`
take \`--prop <name>=<value>\`, once for each: a name given twice is a list (\`--prop tags=europe --prop tags=capitals\`).
A value is text; \`true\` and \`false\` are a checkbox, and a plain number (\`3\`, \`-2.5\`) a number. The card line's own
words (\`title\`, \`off\`, \`next\`, \`notitle\`) are never a name. \`--json\` adds \`properties\` when any are given.

A card file is a card on its own: a page whose properties hold \`kind: card\` and whose body is one card and
its card line, nothing else. The card's id is the file's id (the file has no \`id:\` line). Its title is on its
card line, as every card's (never a \`title:\` property), and its name is \`<kebab-title>-<id>.md\`.
\`card new\` makes one in a folder, with a new id from the vault's counter: \`--title\` (one line) is the
card's title, on its card line, and \`--body\` (\`--body -\` for stdin) the card's text. A name that is already taken is refused. It prints \`made <path>\`; \`--json\` gives
\`id\`, \`path\` and \`title\`.

\`--hide-title\` on \`card add\` and \`card new\` keeps the card's title off the front in review, as the app's
⋯ › "Title on the front" › Hide: the card line gets the part \`notitle\`, after the title
(\`<!-- card: <id>, title "<title>", notitle -->\`), and the title shows only once the whole card is shown. The
part is the same for a card in a page and for a card file. Do not put the title in \`{{ }}\`. Use \`--hide-title\`.

\`card next <id>\` puts a card at the top of the Inbox, as the app's "Move to Up next" does: the card
line gets the part \`next\`, and the Inbox shows the card first, due or not and outside the new cards a
day, until it is answered one time (the answer removes \`next\`). \`--off\` removes it ("Remove from top of
Inbox"). The card is found by its id in the vault of \`<folder>\` (the current folder when none is given).
An archived card stays out of the Inbox. It prints \`<id> is up next (<page>)\` or \`<id> is not up
next (<page>)\`; \`--json\` gives \`id\`, \`page\` and \`next\`.

\`card edit <id>\` updates a card's title (\`--title\`), text (\`--body\`, \`-\` for stdin), properties
(\`--prop <name>=<value>\`, \`--remove-prop <name>\`), or front-title visibility (\`--hide-title\` / \`--show-title\`)
without touching its review history; retitling a standalone card file also renames it to \`<kebab-title>-<id>.md\`.
\`card archive <id>\` toggles \`off\` on the card line (\`--unarchive\` to restore). \`card extract <id>\` moves an
inline card into its own card file (\`--to <dir>\`, default: page's folder) and leaves \`![[<id>]]\` at the same
indent. \`card inline <id> <page.md>\` puts a standalone card file back at its lone embed (migrating \`comments:\`
and moving the old file to \`.trash\`; refuses if other frontmatter keys would be lost unless \`--force\`).

\`board\` manages Excalidraw drawings (\`.excalidraw\`) and draw.io diagrams (\`.drawio\`): \`board new\` creates one
(\`--kind drawing|diagram\`), \`board pictures\` moves an Excalidraw file's images \`--out\` to a folder or \`--inside\`
the file, \`board readonly\` toggles read-only (\`--off\` to make editable), \`board inline\` inserts a new inline
drawing or pulls \`--from <file.excalidraw>\` into a page (lifting embedded images to \`assets/\`, optional \`--trash\`),
and \`board extract\` moves an inline drawing (\`--index <n>\`) out to its own \`.excalidraw\` file (\`--to <dir>\`).

\`card guide\` prints the start page of the card skill: how to write a good card and the formats.
Run \`yaseendocs card guide\` before you add or change a card. The skill is a folder of pages, and the start
page names the others: \`--path\` prints the folder's path in double quotes (it has a space on macOS), so you can
read them. Run inside a vault that has a \`Card skill\` folder at its top (the person's own copy of the skill), the
command uses that folder; anywhere else, the app's copy, which the app makes at its start. Before the app has
started once there is no copy, and the command says so (exit 1).

\`vaults\` lists the vaults the app knows: the recent ones, last used first, then each other vault
that is open or has a number. A line is the name, the folder, \`⌘<n>\` for number n, \`(open)\` for
a window on it. \`--json\` gives \`path\`, \`name\` (display name, else folder name), \`key\` (1-9 or
null), \`open\` and \`lastUsed\` (epoch ms, or null). It reads the app's state file and never
writes it: with the app closed, \`open\` is a window the app opens again at its start.

\`daily\` finds the daily page of a day in a vault, and makes it when there is none. The day is
today, your Mac's own day, or \`--date\`. It uses the app's Daily pages settings
(Settings › Files & Links › Daily pages): the folder, the name style, a folder for each day, and the
daily pages folder's template. A page that is there is never changed. Two runs at one moment, here or
in the app, give one page. \`--find\` only finds: no page is an error, and nothing is made. \`--open\`
then opens the page in the app, as a \`yaseendocs://\` link to it does: the window of its vault comes
to the front, and the app starts if it is closed.

\`new\` makes a page in a folder, as the app's New page does: the folder's \`.template.md\`, the title,
and in a vault with IDs a new id and the file name \`<kebab-title>-<id>.md\`. When that folder (not a
folder in it) already has a page with the title, that page is the answer and nothing is made, so a
run again after a timeout is safe; a \`--body\` is then not written, and stderr says so. \`--body\`
(\`--body -\` for stdin) takes the place of the template's body; a properties block at its top goes
over the template's properties, and \`--title\` always wins.

Both print \`made <path>\` or \`found <path>\`. When another page has the same title, each one is named
on stderr (\`warning: also <path>\`). \`--json\` gives \`path\`, \`title\`, \`id\` (null in a vault
without IDs), \`created\` and \`others\`. A page made while the app is open shows in it at once.

Live app windows, tabs, and navigation: \`open\` and \`navigation open\` open files, folders, or
workspaces in the running app (starting Docs when needed, with \`--read-only\`, \`--tile\`,
\`--display\`, \`--new-window\`, \`--new-tab\`, and \`--no-focus\`). \`window list\`, \`window move\`,
\`window focus\`, \`window minimize\`, and \`window close\` inspect and arrange live windows;
\`tab activate\`, \`tab close\`, and \`tab move\` switch, close, or move tabs across windows;
\`app status\` checks the live app. Run \`yaseendocs <command> --help\` (for example
\`yaseendocs open --help\`, \`yaseendocs window --help\`, \`yaseendocs navigation open --help\`) or
\`yaseendocs capabilities --json\` for the complete flags and JSON schemas.

Exit codes: 0 done · 1 refused or failed (the reason is on stderr) · 2 usage.

Example:
  yaseendocs comment "/vault/Weekly review.md" --title "Numbers check" --body "The Q3 figure is off by one row."
  → #3 added to /vault/Weekly review.md

Plan a day:
  yaseendocs daily /vault --date tomorrow --json        → the page to plan in, made when it is missing
  yaseendocs daily /vault --date 2026-11-02 --find      → that day's page, or exit 1 and nothing made

Make a page with its first text:
  printf '## Plan\\n- Gym' | yaseendocs new "/vault/projects" --title "Gym plan" --body -

Make a card, and see what is due:
  printf 'The capital of {{France}}\\n---\\nParis' | yaseendocs card add "/vault/Geography.md" --after "Cards" --body -
  yaseendocs card new "/vault/Geography" --title "Capital of France" --body "{{Paris}}"
  yaseendocs due /vault --json
  yaseendocs card next WIKI-512 /vault                  → WIKI-512 shows first in the Inbox
`

/** Every flag the contract names; anything else is refused, because `--help` IS the contract (🔒 D1) and a typo must not be absorbed. */
const FLAGS = new Set(['--body', '--title', '--reply-to', '--by', '--date', '--after', '--prop', '--remove-prop', '--card', '--drawing', '--line', ...BOARD_FLAGS])
/** Flags that may come more than once: each value is kept, in order (`--prop`, `--remove-prop`). */
const REPEATED = new Set(['--prop', '--remove-prop'])
/** Flags that take no value. */
const SWITCHES = new Set(['--json', '--help', '-h', '--find', '--open', '--reopen', '--off', '--path', '--hide-title', '--show-title', '--unarchive', '--force', '--markdown', ...BOARD_SWITCHES])

class Usage extends Error {}

export { transformOnDisk } from './cliShared'

function parse(argv: readonly string[]): { verb: string; args: string[]; flags: Map<string, string | true>; repeated: Map<string, string[]> } {
  const args: string[] = []
  const flags = new Map<string, string | true>()
  const repeated = new Map<string, string[]>()
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('-') || a === '-') args.push(a)
    else if (SWITCHES.has(a)) flags.set(a, true)
    else if (!FLAGS.has(a)) throw new Usage(`unknown flag: ${a}`)
    else if (i + 1 < argv.length) {
      const value = argv[++i]
      flags.set(a, value)
      if (REPEATED.has(a)) repeated.set(a, [...(repeated.get(a) ?? []), value])
    } else throw new Usage(`${a} needs a value`)
  }
  const [verb = '', ...rest] = args
  return { verb, args: rest, flags, repeated }
}

/** `#3` for a top-level comment, `#3.1` for a reply; the id when a hand-written entry has no number. */
export function label(comments: readonly PageComment[], c: PageComment): string {
  if (c.n === undefined) return c.id
  const parent = c.reply_to === undefined ? undefined : comments.find((p) => p.id === c.reply_to)
  return parent?.n === undefined ? `#${c.n}` : `#${parent.n}.${c.n}`
}

const firstLine = (c: PageComment): string => c.title ?? c.body.split('\n', 1)[0]

/**
 * The comment `ref` names: its id, or its number the way the app and the receipts show it —
 * `#3` / `3` (top level), `#3.1` / `3.1` (reply 1 of #3). An id wins when both could match. Found
 * by the SAME `label` the listing prints, so what an agent reads is what it can type.
 */
export function find(comments: readonly PageComment[], ref: string): PageComment | undefined {
  const byId = comments.find((c) => c.id === ref)
  if (byId !== undefined) return byId
  const number = /^#?(\d+(?:\.\d+)?)$/.exec(ref)?.[1]
  return number === undefined ? undefined : comments.find((c) => label(comments, c) === `#${number}`)
}

/** One line per comment: label, stamp, writer, then the title or first line. Replies indented under their parent. */
function listing(comments: readonly PageComment[]): string {
  const line = (c: PageComment, indent: string) =>
    `${indent}${label(comments, c)}  ${c.id}  ${c.at}  ${c.by === undefined ? '' : `(${c.by})  `}${c.resolved === undefined ? '' : '[resolved]  '}${firstLine(c)}`
  return threadsOf(comments)
    .flatMap(({ comment, replies }) => [line(comment, ''), ...replies.map((r) => line(r, '  '))])
    .join('\n')
}

/** The caller's name: its --by, else `agent` — what `comment` writes and what `edit` / `delete` may change. */
const callerOf = (flags: Map<string, string | true>): string => str(flags, '--by')?.trim() || AGENT_HANDLE

/** The comment `ref` names (id or number), or the refusal. Returns the parse it did, so callers label without parsing again. */
function named(content: string, ref: string, page: string): { comments: PageComment[]; target: PageComment } {
  const comments = readComments(content)
  const target = find(comments, ref)
  if (target === undefined) throw new Error(`no comment ${ref} on ${page}`)
  return { comments, target }
}

/** A comment the caller may edit or delete: it carries the caller's own `by` (YAZ-4615 D2, `ownedBy`). */
function callerOwned(content: string, ref: string, page: string, by: string): { comments: PageComment[]; target: PageComment } {
  const found = named(content, ref, page)
  const { comments, target } = found
  if (!ownedBy(target, by)) {
    const writer = target.by?.trim() ? `by ${target.by.trim()}` : 'by a person'
    throw new Error(`${label(comments, target)} was left ${writer} — only its writer can edit or delete it (--by)`)
  }
  return found
}

/** Open comments only (YAZ-4615 D3): a resolved one goes, and so does every reply of a resolved parent. */
function openOnly(comments: readonly PageComment[]): PageComment[] {
  const resolved = new Set(comments.filter((c) => c.resolved !== undefined).map((c) => c.id))
  return comments.filter((c) => !resolved.has(c.id) && !(c.reply_to !== undefined && resolved.has(c.reply_to)))
}

/** `comments <folder>` (YAZ-4615 item 6): every page under it that has comments, by title and path. */
async function folderComments(target: string, flags: Map<string, string | true>, io: Io): Promise<void> {
  const files: string[] = []
  await walk(target, files)
  const records = [...(await scanAll(target, files)).values()].sort((a, b) => (a.path < b.path ? -1 : 1))
  const pages: { title: string; path: string; comments: PageComment[] }[] = []
  for (const r of records) {
    const all = readComments((await readPage(r.path)).content)
    const comments = flags.has('--open') ? openOnly(all) : all
    if (comments.length > 0) pages.push({ title: r.title, path: r.path, comments })
  }
  if (flags.has('--json')) io.stdout(`${JSON.stringify(pages.map((p) => ({ title: p.title, path: p.path, threads: threadsOf(p.comments) })), null, 2)}\n`)
  else io.stdout(pages.length === 0 ? `no ${flags.has('--open') ? 'open ' : ''}comments under ${target}\n` : pages.map((p) => `${p.title}  ${p.path}\n${listing(p.comments).replace(/^/gm, '  ')}\n`).join(''))
}

/** The vault a folder is in: the nearest folder at or above it that holds `.yaseendocs/`; null when there is none. */
async function vaultRoot(from: string): Promise<string | null> {
  for (let dir = from; ; dir = dirname(dir)) {
    if ((await stat(join(dir, VAULT_CONFIG_DIR)).catch(() => null))?.isDirectory()) return dir
    if (dir === dirname(dir)) return null
  }
}

async function bodyOf(flags: Map<string, string | true>, io: Io): Promise<string> {
  const body = flags.get('--body')
  if (typeof body !== 'string') throw new Usage('--body is required')
  return body === '-' ? io.stdin() : body
}

/** The card settings of the vault at `root` (`.yaseendocs/settings.json`'s `review` section, else `review.json`), or the defaults. */
async function reviewSettings(root: string): Promise<ReviewSettings> {
  return sanitizeReviewSettings(await readVaultSettingsFile(root, REVIEW_SETTINGS_FILE).catch(() => null))
}

/** The ID vault of `dir` (YAZ-4946 D8: only a vault that gives IDs has cards), or the refusal. */
async function cardVault(dir: string, what: string): Promise<string> {
  const root = await idVault(dir)
  if (root === null) throw new Error(`${what}'s vault does not give its pages IDs, so it has no cards (turn on "Give this vault's pages IDs" in the app's Settings)`)
  return root
}

/** The title of each card of a page, in page order: off its card line (YAZ-5308), as the page is on disk now. */
async function cardTitles(page: string): Promise<string[]> {
  const { content } = await readPage(page)
  return pageCards(content).map((card) => cardTitleOf(card.line))
}

/** `cardFile: true` for a card that lives in a card file (YAZ-5037), nothing for a card in a page: a row's own key. */
const inCardFile = (record: IndexRecord | undefined): { cardFile?: true } => (record?.kind === 'card' ? { cardFile: true } : {})

/**
 * `due` (YAZ-4963, idea 12): the cards due now, or every card of one page with the day it is next due. The date
 * is computed by the same `shared/cardSchedule.ts` the Inbox uses, from the same scan, so the two agree. Waits are
 * whole days (YAZ-5702, as Mochi, YAZ-5703). A card that comes back today (a Forgot, a new card's first ✓) is due
 * now, listed as `back` (`--json`: `comesBack: true`).
 */
async function due(target: string, json: boolean, io: Io): Promise<void> {
  const day = (ms: number): string => new Date(ms).toLocaleDateString('en-CA') // the LOCAL day, as YYYY-MM-DD
  const iso = (ms: number): string => new Date(ms).toISOString()
  const now = Date.now()
  if (!(await fsCall(target, () => stat(target))).isDirectory()) {
    requireMarkdownFile(target)
    const root = await cardVault(dirname(target), target)
    const settings = await reviewSettings(root)
    const titles = await cardTitles(target)
    // `off` is the card's own archive (HELP, YAZ-5046). With review off for the whole vault, ONE line says so, and each card keeps its day.
    const record = await scanFile(root, target)
    const rows = (record.cards ?? []).map((card, i) => {
      const state = cardState(card.reviews, settings)
      return { id: card.id, page: target, title: titles[i] ?? '', due: card.off ? null : state.isNew || card.next ? iso(now) : iso(state.due!), isNew: state.isNew, next: card.next, off: card.off, comesBack: state.comesBack, ...(card.fix === true && { fix: true as const }), ...inCardFile(record) }
    })
    if (!settings.enabled && rows.length > 0) io.stderr(`cards are off for this vault (Settings › Cards › Use cards in this vault): no card is due\n`)
    if (json) io.stdout(`${JSON.stringify(rows, null, 2)}\n`)
    else
      io.stdout(
        rows.length === 0
          ? `no cards on ${target}\n`
          : rows.map((r) => `${r.due === null ? 'off       ' : r.next ? 'next      ' : r.isNew ? 'new       ' : r.comesBack ? 'back      ' : day(Date.parse(r.due))}  ${r.id ?? '(no id yet)'}  ${r.title}${'fix' in r ? '  fix' : ''}\n`).join(''),
      )
    return
  }
  const root = await cardVault(target, target)
  const settings = await reviewSettings(root)
  const files: string[] = []
  await walk(root, files)
  const records = [...(await scanAll(root, files.filter((file) => !isFolderSettingsPath(file)))).values()]
  // The whole vault is read, so the new cards begun today count wherever they are; the folder then keeps its own.
  const folder = target === root ? '' : target.slice(root.length + 1).split(/[\\/]/).join('/')
  const queue = cardQueue(records, settings, now, folder, undefined, (await vaultIds(root)).letters)
  const titles = new Map<string, string[]>()
  for (const { path } of queue) if (!titles.has(path)) titles.set(path, await cardTitles(path))
  const byPath = new Map(records.map((r) => [r.path, r]))
  const comesBack = (q: (typeof queue)[number]): boolean => !q.isNew && cardState(byPath.get(q.path)?.cards?.[q.index]?.reviews ?? [], settings).comesBack
  const rows = queue.map((q) => ({ id: q.id, page: q.path, title: titles.get(q.path)?.[q.index] ?? '', due: iso(q.due), isNew: q.isNew, next: q.next, comesBack: comesBack(q), ...inCardFile(byPath.get(q.path)) }))
  if (json) io.stdout(`${JSON.stringify(rows, null, 2)}\n`)
  else if (!settings.enabled) io.stdout(`cards are off for this vault (Settings › Cards › Use cards in this vault): no card is due\n`)
  else io.stdout(rows.length === 0 ? `nothing is due under ${target}\n` : rows.map((r) => `${r.next ? 'next      ' : r.isNew ? 'new       ' : r.comesBack ? 'back      ' : day(Date.parse(r.due))}  ${r.id}  ${r.title}  ${r.page}\n`).join(''))
}

/** The app's state file as the store itself reads it (`parseState`); only READ. No file yet is the default state; a damaged one is refused and left for the app to move aside. */
async function readState(): Promise<AppState> {
  const file = join(userDataDir(process.env, process.platform, homedir()), STATE_FILE)
  const text = await readRaw(file, 'utf8').catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return null
    throw err
  })
  const state = text === null ? defaultAppState() : parseState(text)
  if (state === null) throw new Error(`${file} is not a valid app state`)
  return state
}

/**
 * The settings the app would start with now (YAZ-4269 D3): the state file's, then the newest file of another Mac in
 * the settings folder (YAZ-3276), merged as the app merges it at its start. On a Mac whose app has not run since a
 * change made on another one, that change still counts. A folder that can't be read is skipped. Nothing is written.
 */
async function settingsNow(): Promise<SettingsState> {
  const state = await readState()
  if (state.settingsFolder === null) return state.settings
  const files = await otherMacFiles(state.settingsFolder, await macId()).catch(() => [])
  const newer = newestFile(files, state.settingsSavedAt)
  return newer === null ? state.settings : mergeFolderSettings(state.settings, newer.settings)
}

/**
 * `vaults` (YAZ-2556 🔒 D2): the vaults the app knows — `listVaults`, over the app's state file as
 * the store itself reads it (`parseState`) — in that function's order: the recents, last used first,
 * then each other vault that is open or has a number. (The ⌘O panel draws the same rows and puts the
 * open ones first.) It only READS: no file yet is no vaults, and a damaged one is refused and left
 * for the app to move aside.
 */
async function vaults(json: boolean, io: Io): Promise<void> {
  const rows = listVaults(await readState())
  if (json) io.stdout(`${JSON.stringify(rows, null, 2)}\n`)
  else io.stdout(rows.length === 0 ? 'no vaults\n' : rows.map((v) => `${v.name}  ${v.path}${v.key === null ? '' : `  ⌘${v.key}`}${v.open ? '  (open)' : ''}\n`).join(''))
}

/** The day `--date` names, on this Mac's own calendar: today, tomorrow, yesterday or `YYYY-MM-DD` (D9); today when it is not given. */
export function dayOf(text: string | undefined, now = new Date()): Date {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const shift = { today: 0, tomorrow: 1, yesterday: -1 }[text ?? 'today']
  if (shift !== undefined) return new Date(today.getFullYear(), today.getMonth(), today.getDate() + shift)
  const [, y, m, d] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text ?? '') ?? []
  const day = new Date(Number(y), Number(m) - 1, Number(d))
  if (y === undefined || day.getFullYear() !== Number(y) || day.getMonth() !== Number(m) - 1 || day.getDate() !== Number(d)) throw new Usage('--date takes today, tomorrow, yesterday or a day as YYYY-MM-DD')
  return day
}

/** A page's path from its vault's folder, as `links` and `mentions` print it. */
const vaultPath = (r: IndexRecord): string => (r.folder === '' ? r.name : `${r.folder}/${r.name}`)

const byPath = (a: IndexRecord, b: IndexRecord): number => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)

/**
 * A scanned record as the app's index hands it out (`vaultIndex/live.ts` `getIndex`): in a vault with IDs, its id as an
 * ID of that vault (the letters it had before read as the current ones), or none; in a vault without, no id, and the
 * title its file name gives (YAZ-2523 V12: `title:` is a field like any other there).
 */
function asIndexed(r: IndexRecord, letters: readonly string[] | undefined): IndexRecord {
  const { id: held, ...rest } = r
  if (letters === undefined) return { ...rest, title: fileTitle(r) }
  const id = vaultPageId(held, letters)
  return id === undefined ? rest : { ...rest, id }
}

/**
 * `mentions` (YAZ-4740 L6): every page and folder that links to `page` — its Linked mentions in the app. The same walk
 * and scan as `links`; resolved by the app's own rule (`@shared/linkResolver`) and gathered by the app's own map
 * (`@shared/mentions`), so the command and the app list the same pages.
 */
async function mentions(page: string, json: boolean, io: Io): Promise<void> {
  const idRoot = await idVault(dirname(page))
  const root = idRoot ?? (await vaultRoot(dirname(page)))
  if (root === null) throw new Error(`${page} is in no vault (no ${VAULT_CONFIG_DIR} folder above it)`)
  const letters = idRoot === null ? undefined : (await vaultIds(root)).letters
  const files: string[] = []
  await walk(root, files)
  const scanned = [...(await scanAll(root, files)).values()].sort(byPath).map((r) => asIndexed(r, letters))
  const records = scanned.filter((r) => !isFolderSettingsPath(r.path))
  const folders = scanned.filter((r) => isFolderSettingsPath(r.path))
  if (!records.some((r) => r.path === page)) throw new Error(`${page} is not a page of ${root}`)
  const resolvePage = makeResolver(records.map((record) => ({ record })), root, { folders, letters })
  const found = mentionsOf(records, folders, (target) => resolvePage(target)?.record.path ?? null).get(page) ?? []
  const rows = found.map((r) =>
    isFolderSettingsPath(r.path) ? { title: r.title, path: r.folder, kind: 'folder' as const } : { title: r.title, path: vaultPath(r), kind: r.kind === 'card' ? ('card' as const) : ('page' as const) },
  )
  if (json) io.stdout(`${JSON.stringify(rows, null, 2)}\n`)
  else io.stdout(rows.length === 0 ? `nothing links to ${page}\n` : rows.map((r) => `${r.title}  ${r.kind === 'folder' ? `${r.path}/` : r.path}\n`).join(''))
}

/** `made <path>` or `found <path>`, each other page of the title on stderr (D8); `--json` the whole answer. */
function report(io: Io, flags: Map<string, string | true>, page: FoundPage): void {
  for (const other of page.others) io.stderr(`warning: also ${other}\n`)
  io.stdout(flags.has('--json') ? `${JSON.stringify(page, null, 2)}\n` : `${page.created ? 'made' : 'found'} ${page.path}\n`)
}

/**
 * macOS `open`, Windows `explorer.exe`, Linux `xdg-open` (no shell, so a `&` in a path is a letter): the link goes
 * to the app as a click on it would. `explorer.exe` answers 1 also when it opened the link, so on Windows only a
 * failed start counts.
 */
const openLink = (link: string): Promise<void> =>
  new Promise((done, fail) => {
    const win = process.platform === 'win32'
    const opener = win ? 'explorer.exe' : process.platform === 'linux' ? 'xdg-open' : 'open'
    execFile(opener, [link], (err) =>
      err === null || (win && typeof err.code === 'number') ? done() : fail(new Error(`the page is ready, but the app could not be asked to open it: ${err.message}`)),
    )
  })

/** A flag that `verb` does not take is refused, not ignored: an agent that passed it meant something by it. */
const onlyFlags = (verb: string, flags: Map<string, string | true>, takes: readonly string[]): void =>
  checkFlags(verb, flags, takes, (msg) => new Usage(msg))

/** `daily` (YAZ-4269 D2, D5, D6, D9, D10): a day's daily page of a vault, found or made by the app's own rules. */
async function daily(target: string | undefined, flags: Map<string, string | true>, io: Io): Promise<void> {
  onlyFlags('daily', flags, ['--date', '--find', '--open', '--json'])
  if (target === undefined) throw new Usage('daily needs a vault')
  const day = dayOf(str(flags, '--date'))
  const root = resolve(target)
  // YAZ-5491: the vault's daily-pages.json; the app's settings only for a vault with none.
  const settings = await vaultDailySettings(root, await vaultNewPlacesSettings(root, await settingsNow()))
  const page = await dailyPage(root, settings, day, !flags.has('--find'))
  if (page === null) throw new Error(`no daily page "${dailyPageName(settings.dailyPageFormat, day).trim()}" in ${root}`)
  report(io, flags, page)
  if (flags.has('--open')) await (io.open ?? openLink)(fileLink(page.path))
}

/** `new` (YAZ-4269 D4, D7): a page in a folder by the app's own rules; the one of that title when the folder has it. */
async function newCommand(target: string | undefined, flags: Map<string, string | true>, io: Io): Promise<void> {
  onlyFlags('new', flags, ['--title', '--body', '--json'])
  if (target === undefined) throw new Usage('new needs a folder')
  const title = str(flags, '--title')?.trim()
  if (title === undefined || title === '') throw new Usage('new needs --title')
  const body = flags.has('--body') ? await bodyOf(flags, io) : undefined
  // YAZ-5490: the comment hint of the folder's vault (its new-places.json), else the app's.
  const vault = await vaultRootOf(resolve(target))
  const app = await settingsNow()
  const page = await newPage(resolve(target), title, body, (vault === null ? app : await vaultNewPlacesSettings(vault, app)).commentsHint)
  if (!page.created && body !== undefined) io.stderr(`warning: --body was not written: ${page.path} was already there\n`)
  report(io, flags, page)
}

/** A card file holds one card (YAZ-5037): `card add` never puts a second one in it. */
const CARD_FILE_REFUSED = 'This is a card file. Use `card new`.'

/** The title flag of `card add` and `card new` (YAZ-5308: the card's title, on its card line): one line of text, '' when not given. */
function cardTitleFlag(flags: Map<string, string | true>): string {
  const titleFlag = flags.get('--title')
  if (titleFlag === true) throw new Usage('--title needs a text')
  const titleLine = titleFlag?.trim() ?? ''
  if (titleFlag !== undefined && (titleLine === '' || /[\r\n]/.test(titleLine))) throw new Usage('--title needs one line of text')
  return titleLine
}

/**
 * The card's own properties from `--prop <name>=<value>` (YAZ-5386; YAZ-5349 option A: on its card line): a name
 * given twice (in any capitals) is a list; `true`/`false` a checkbox, a plain number a number, else text. A name the
 * card line cannot hold is refused before any number is taken.
 */
function cardProps(values: readonly string[] = []): Record<string, CardPropertyValue> {
  const out: Record<string, CardPropertyValue> = {}
  for (const raw of values) {
    const at = raw.indexOf('=')
    const name = at === -1 ? '' : raw.slice(0, at).trim()
    if (at === -1 || name === '') throw new Usage(`--prop needs <name>=<value>, not ${raw}`)
    if (!isCardPropertyName(name)) throw new Usage(`--prop: "${name}" is a word the card line uses; choose another name`)
    const text = raw.slice(at + 1)
    const value: CardPropertyScalar = text === 'true' || text === 'false' ? text === 'true' : /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text) ? Number(text) : text
    const held = Object.keys(out).find((k) => keyFold(k) === keyFold(name))
    if (held === undefined) out[name] = value
    else out[held] = [...(Array.isArray(out[held]) ? out[held] : [out[held]]), value]
  }
  return out
}

/** `line` with `properties` on it, in their order (YAZ-5386). */
const withCardProps = (line: CardLine, properties: Record<string, CardPropertyValue>): CardLine => Object.entries(properties).reduce((l, [name, value]) => withCardProperty(l, name, value), line)

/**
 * The new card's line (YAZ-5135, YAZ-5308, YAZ-5386): its ID, its title (`title "<text>"`, none for an empty one), `notitle`
 * with `--hide-title`, as ⋯ › "Title on the front" › Hide writes it, and its `--prop` properties.
 */
const newCardLine = (id: string, title: string, flags: Map<string, string | true>, properties: Record<string, CardPropertyValue>): CardLine =>
  withCardProps(withCardNoTitle(withCardTitle({ parts: [{ kind: 'id', id }, { kind: 'created', at: cardTime(Date.now()) }] }, title), flags.has('--hide-title')), properties)

/** `card add` (YAZ-4963, idea 16): a card with a real ID from the vault's counter, written atomically. */
async function cardAdd(page: string, flags: Map<string, string | true>, io: Io, props?: readonly string[]): Promise<void> {
  onlyFlags('card add', flags, ['--body', '--title', '--prop', '--after', '--hide-title', '--json'])
  const body = (await bodyOf(flags, io)).replace(/\r\n/g, '\n').replace(/^\n+|\s+$/g, '')
  if (body === '') throw new Usage('card add needs a --body with text')
  const title = cardTitleFlag(flags)
  const properties = cardProps(props)
  const root = await cardVault(dirname(page), page)
  const after = str(flags, '--after')
  // The page and the heading are checked before a number is taken: a refusal costs no number.
  const content = (await readFile(page)).content
  if (isCardFileContent(content)) throw new Error(CARD_FILE_REFUSED)
  sectionPlace(splitFrontmatter(withLf(content)).body, after)
  // The door (YAZ-2677 D4): the count file is on disk before the card is written (R18), the app's own number.
  const id = (await mintIds(root, 1))?.[0]
  if (id === undefined) throw new Error(`${page}'s vault does not give its pages IDs, so it has no cards`)
  const block = cardBlock(body, newCardLine(id, title, flags, properties))
  // The page keeps its own line end, `\r\n` or `\n` (YAZ-5146): the card is written with it.
  await transformOnDisk(page, (fresh) => inLineEnds(fresh, (lf) => {
    if (isCardFileContent(lf)) throw new Error(CARD_FILE_REFUSED)
    const { frontmatter, body } = splitFrontmatter(lf)
    const lines = body.split('\n')
    const at = sectionPlace(body, after)
    // One blank line before the card and one after it; the page's own blank lines stay.
    let from = at
    while (from > 0 && lines[from - 1].trim() === '') from--
    const before = lines.slice(0, from)
    const rest = lines.slice(at)
    const next = [...before, ...(before.length > 0 ? [''] : []), block, ...(rest.some((l) => l !== '') ? ['', ...rest] : [''])]
    return frontmatter + next.join('\n')
  }))
  io.stdout(flags.has('--json') ? `${JSON.stringify({ id, page, title, ...(Object.keys(properties).length > 0 && { properties }) }, null, 2)}\n` : `added ${id} to ${page}\n`)
}

/**
 * `card new` (YAZ-5037): a card file in `dir` — `kind: card`, and one card with the title on its card line (YAZ-5308)
 * whose text is the body when one is given — with a new ID from the vault's counter, named `<kebab-title>-<id>.md` as a page is.
 * The folder is checked before a number is taken. The create never writes over a file: a name that is taken is refused
 * (the number is spent, as the app's New page spends one on a create that fails).
 */
async function cardNew(dir: string, flags: Map<string, string | true>, io: Io, props?: readonly string[]): Promise<void> {
  onlyFlags('card new', flags, ['--title', '--body', '--prop', '--hide-title', '--json'])
  const title = cardTitleFlag(flags)
  if (title === '') throw new Usage('card new needs --title')
  const properties = cardProps(props)
  const body = flags.has('--body') ? (await bodyOf(flags, io)).replace(/\r\n/g, '\n').replace(/^\n+|\s+$/g, '') : ''
  const at = await stat(dir).catch(() => null)
  if (at === null) throw new Error(`no folder ${dir}`)
  if (!at.isDirectory()) throw new Error(`${dir} is not a folder`)
  const root = await cardVault(dir, dir)
  // A folder the vault does not show (`.trash`, `.yaseendocs`, node_modules) is outside it: the index never reads its files.
  if (relative(root, dir).split(sep).some((name) => name !== '' && isSkipped(name))) throw new Error(`${dir} is not a folder the vault shows`)
  const id = (await mintIds(root, 1))?.[0]
  if (id === undefined) throw new Error(`${dir}'s vault does not give its pages IDs, so it has no cards`)
  const path = join(dir, cardFileName(title, id))
  // No door: a card file carries no page `id:` (its card's ID is the file's), so the content is written as it is.
  await createFile({ path, content: cardFileContent(title, body, newCardLine(id, title, flags, properties)) }, null).catch((err: unknown) => {
    throw err instanceof BridgeFailure && err.code === 'ALREADY_EXISTS' ? new Error(`${path} is already there`) : err
  })
  io.stdout(flags.has('--json') ? `${JSON.stringify({ id, path, title, ...(Object.keys(properties).length > 0 && { properties }) }, null, 2)}\n` : `made ${path}\n`)
}

/**
 * `card next` (YAZ-4999 D3): the card with ID `ref` in the vault of `from` up next, or no longer (`--off`) — the part
 * `next` on its card line, as the app's "Move to Up next" writes it. The first page in path order that holds the
 * ID is the card's (the Inbox shows that one too). Written atomically; the same mark again writes nothing.
 */
async function cardNext(ref: string, from: string, flags: Map<string, string | true>, io: Io): Promise<void> {
  onlyFlags('card next', flags, ['--off', '--json'])
  if (!isNumberId(ref)) throw new Usage(`card next needs a card id (WIKI-512), not ${ref}`)
  const id = canonicalPageId(ref)
  const root = await cardVault(from, from)
  const files: string[] = []
  await walk(root, files)
  const records = [...(await scanAll(root, files.filter((file) => !isFolderSettingsPath(file)))).values()].sort(byPath)
  const record = records.find((r) => r.cards?.some((card) => card.id === id))
  if (record === undefined) throw new Error(`no card ${id} in ${root}`)
  const on = !flags.has('--off')
  await transformOnDisk(record.path, (content) => changeCard(content, id, (line) => withCardNext(line, on)))
  if (on && record.cards?.find((card) => card.id === id)?.off === true) io.stderr(`${id} is archived: it shows in the Inbox once it is unarchived\n`)
  io.stdout(flags.has('--json') ? `${JSON.stringify({ id, page: record.path, next: on }, null, 2)}\n` : `${id} is ${on ? '' : 'not '}up next (${record.path})\n`)
}

/**
 * `card guide` (YAZ-5110, decision 6): the card skill's start page, or with `--path` its folder in double quotes. The
 * vault is the one the current folder is in; its own `Card skill` folder wins over the app's copy (suggestion 18,
 * `cardSkillFolder`). The app's copy is `<userData>/card-skill`, found as `vaults` finds the state file.
 */
async function cardGuide(args: readonly string[], flags: Map<string, string | true>, io: Io): Promise<void> {
  onlyFlags('card guide', flags, ['--path'])
  if (args.length > 0) throw new Usage('card guide takes no argument')
  const appCopy = join(userDataDir(process.env, process.platform, homedir()), CARD_SKILL_DIR)
  const folder = cardSkillFolder(await vaultRoot(process.cwd()), appCopy, (path) => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true)
  if (!(await stat(folder).catch(() => null))?.isDirectory()) throw new Error(`The card skill is not there yet: start Yaseen Docs once to make ${folder}`)
  if (flags.has('--path')) {
    io.stdout(`"${folder}"\n`)
    return
  }
  const start = await readRaw(join(folder, CARD_SKILL_START_PAGE), 'utf8').catch(() => null)
  if (start === null) throw new Error(`no ${CARD_SKILL_START_PAGE} in ${folder}`)
  io.stdout(start.endsWith('\n') ? start : `${start}\n`)
}

/** Runs `git remote get-url origin` ONLY when `.git` exists directly at `vaultRoot` (YAZ-6786 D2 / W5). */
async function repoSlugAtVaultRoot(vaultRoot: string): Promise<string | null> {
  if ((await stat(join(vaultRoot, '.git')).catch(() => null)) === null) return null
  const stdout = await new Promise<string | null>((resolveOut) => {
    execFile('git', ['-C', vaultRoot, 'remote', 'get-url', 'origin'], { timeout: 2_000 }, (err, out) => {
      resolveOut(err ? null : out.trim() || null)
    })
  })
  return stdout === null ? null : repoOfRemote(stdout)
}

/** Finds the nearest directory containing `.git` walking up from `startDir`, or null. */
async function nearestGitRoot(startDir: string): Promise<string | null> {
  for (let at = resolve(startDir); ; at = dirname(at)) {
    if ((await stat(join(at, '.git')).catch(() => null)) !== null) return at
    if (dirname(at) === at) return null
  }
}

/** `yaseendocs link <path> [--card <id>] [--drawing <n>] [--line <n>] [--markdown] [--json]` (YAZ-6786 W5). */
async function linkCommand(rawPath: string | undefined, flags: Map<string, string | true>, io: Io): Promise<void> {
  onlyFlags('link', flags, ['--card', '--drawing', '--line', '--markdown', '--json'])
  if (rawPath === undefined) throw new Usage('link needs a file or folder path')
  const targetPath = resolve(rawPath)
  const st = await stat(targetPath).catch(() => null)
  if (st === null) throw new Error(`not found: ${targetPath}`)
  const isDir = st.isDirectory()

  const cardArg = str(flags, '--card')
  if (cardArg !== undefined && !isValidItemId(cardArg)) throw new Usage(`invalid --card id: ${cardArg}`)

  const drawingArg = str(flags, '--drawing')
  let drawingIndex: number | undefined
  if (drawingArg !== undefined) {
    if (!/^\d{1,4}$/.test(drawingArg)) throw new Usage(`--drawing must be a non-negative integer, got: ${drawingArg}`)
    drawingIndex = Number(drawingArg)
  }

  const lineArg = str(flags, '--line')
  let line: number | undefined
  if (lineArg !== undefined) {
    if (!/^[1-9]\d{0,6}$/.test(lineArg)) throw new Usage(`--line must be a positive integer, got: ${lineArg}`)
    line = Number(lineArg)
  }

  const searchStart = isDir ? targetPath : dirname(targetPath)
  const vaultRoot = (await vaultRootOf(searchStart)) ?? (await nearestGitRoot(searchStart)) ?? searchStart
  const repo = await repoSlugAtVaultRoot(vaultRoot)
  const vault: DocsVaultRef = repo !== null ? { kind: 'repo', repo } : { kind: 'vault', vault: basename(vaultRoot) }

  const idRoot = await idVault(searchStart)
  const letters = idRoot === null ? null : (await vaultIds(idRoot)).letters

  let itemId: string | undefined
  let title: string | undefined

  const readFrontmatterMeta = async (mdPath: string): Promise<{ id?: string; title?: string; body: string; content: string } | null> => {
    const content = await readRaw(mdPath, 'utf8').catch(() => null)
    if (content === null) return null
    const { frontmatter, body } = splitFrontmatter(content)
    const { properties } = parseFrontmatter(frontmatter)
    const rawId = properties[PAGE_ID_KEY]
    const id =
      letters !== null
        ? vaultPageId(rawId, letters)
        : isPageId(rawId)
          ? canonicalPageId(rawId)
          : undefined
    const propTitle = typeof properties.title === 'string' && properties.title.trim() !== '' ? properties.title.trim() : undefined
    return { id, title: propTitle, body, content }
  }

  if (cardArg !== undefined) {
    itemId = cardArg
    if (!isDir && /\.(md|markdown)$/i.test(targetPath)) {
      const meta = await readFrontmatterMeta(targetPath)
      if (meta !== null) {
        const wanted = cardArg.toLowerCase()
        const card = pageCards(meta.body).find((c) => cardIdOf(c.line)?.toLowerCase() === wanted)
        if (card !== undefined) {
          itemId = cardIdOf(card.line) ?? cardArg
          const cTitle = cardTitleOf(card.line)
          if (cTitle !== '') title = cTitle
        }
      }
    }
  } else if (isDir) {
    if (targetPath !== vaultRoot) {
      const folderMeta = await readFrontmatterMeta(join(targetPath, '.folder.md'))
      if (folderMeta !== null) {
        itemId = folderMeta.id
        title = folderMeta.title
      }
    }
  } else if (/\.(md|markdown)$/i.test(targetPath)) {
    const meta = await readFrontmatterMeta(targetPath)
    if (meta !== null) {
      if (isCardFileContent(meta.content)) {
        const card = pageCards(meta.body)[0]
        itemId = (card !== undefined ? cardIdOf(card.line) : null) ?? meta.id
        title = (card !== undefined ? cardTitleOf(card.line) : '') || meta.title
      } else {
        itemId = meta.id
        title = meta.title
      }
    }
  }

  const extras = {
    ...(drawingIndex !== undefined ? { drawingIndex } : {}),
    ...(line !== undefined ? { line } : {}),
  }

  let item: DocsItemRef
  if (itemId !== undefined) {
    item = { kind: 'id', id: itemId, ...extras }
  } else if (targetPath === vaultRoot) {
    item = { kind: 'vault-root' }
  } else {
    const relPath = relative(vaultRoot, targetPath).split(sep).join('/')
    if (relPath === '' || !isSafeRelPath(relPath)) throw new Error(`path is outside vault root: ${targetPath}`)
    item = { kind: 'path', relPath, ...extras }
  }

  const target: DocsLinkTarget = { vault, item }
  const url = buildDocsLink(target)
  const fallbackName = isDir ? basename(targetPath) : basename(targetPath).replace(/\.(md|markdown|excalidraw|drawio\.svg|drawio)$/i, '') || basename(targetPath)
  const finalTitle = title ?? fallbackName
  const markdown = `[${finalTitle.replace(/[[\]]/g, '\\$&')}](${url})`

  if (flags.has('--json')) {
    io.stdout(`${JSON.stringify({ url, title: finalTitle, markdown, vault, item }, null, 2)}\n`)
  } else if (flags.has('--markdown')) {
    io.stdout(`${markdown}\n`)
  } else {
    io.stdout(`${url}\n`)
  }
}

async function run(argv: readonly string[], io: Io): Promise<void> {
  const { verb, args, flags, repeated } = parse(argv)
  if (verb === '' || verb === 'help' || flags.has('--help') || flags.has('-h')) {
    io.stdout(HELP)
    return
  }
  if (verb === 'vaults') return vaults(flags.has('--json'), io)
  if (verb === 'link') return linkCommand(args[0], flags, io)
  if (verb === 'daily') return daily(args[0], flags, io)
  if (verb === 'new') return newCommand(args[0], flags, io)
  if (verb === 'mentions') {
    onlyFlags('mentions', flags, ['--json'])
    if (args[0] === undefined) throw new Usage('mentions needs a page')
    const page = resolve(args[0])
    requireMarkdownFile(page)
    return mentions(page, flags.has('--json'), io)
  }
  if (verb === 'card') {
    if (args[0] === 'next') {
      if (args[1] === undefined) throw new Usage('card next needs a card id')
      return cardNext(args[1], resolve(args[2] ?? '.'), flags, io)
    }
    if (args[0] === 'new') {
      if (args[1] === undefined) throw new Usage('card new needs a folder')
      return cardNew(resolve(args[1]), flags, io, repeated.get('--prop'))
    }
    if (args[0] === 'edit') {
      if (args[1] === undefined) throw new Usage('card edit needs a card id')
      return cardEdit(args[1], resolve(args[2] ?? '.'), flags, io, repeated.get('--prop'), repeated.get('--remove-prop'))
    }
    if (args[0] === 'archive') {
      if (args[1] === undefined) throw new Usage('card archive needs a card id')
      return cardArchive(args[1], resolve(args[2] ?? '.'), flags, io)
    }
    if (args[0] === 'extract') {
      if (args[1] === undefined) throw new Usage('card extract needs a card id')
      return cardExtract(args[1], resolve(args[2] ?? '.'), flags, io)
    }
    if (args[0] === 'inline') {
      if (args[1] === undefined) throw new Usage('card inline needs a card id and a page')
      if (args[2] === undefined) throw new Usage('card inline needs a page')
      return cardInline(args[1], resolve(args[2]), flags, io)
    }
    if (args[0] === 'guide') return cardGuide(args.slice(1), flags, io)
    if (args[0] !== 'add') throw new Usage(args[0] === undefined ? 'card needs add, new, edit, archive, extract, inline, next or guide' : `unknown card command: ${args[0]}`)
    if (args[1] === undefined) throw new Usage('card add needs a page')
    const page = resolve(args[1])
    requireMarkdownFile(page)
    return cardAdd(page, flags, io, repeated.get('--prop'))
  }
  if (verb === 'board') return boardCommand(args, flags, io)
  if (verb === 'due') {
    onlyFlags('due', flags, ['--json'])
    if (args[0] === undefined) throw new Usage('due needs a page or a folder')
    return due(resolve(args[0]), flags.has('--json'), io)
  }
  const page = args[0] === undefined ? undefined : resolve(args[0])
  if (page === undefined) throw new Usage(`${verb} needs a page`)
  if (verb === 'comments' && (await stat(page).catch(() => null))?.isDirectory()) return folderComments(page, flags, io)
  requireMarkdownFile(page) // a page is Markdown; every verb refuses anything else before any I/O

  switch (verb) {
    case 'comment': {
      const body = await bodyOf(flags, io)
      const id = newCommentId()
      const replyRef = str(flags, '--reply-to')
      const content = await transformOnDisk(page, (fresh) => {
        // The model keeps an unknown `reply_to` as given (the UI never passes one); the command REFUSES it, so a typo cannot orphan a reply.
        const parent = replyRef === undefined ? undefined : find(readComments(fresh), replyRef)
        if (replyRef !== undefined && parent === undefined) throw new Error(`no comment ${replyRef} on ${page}`)
        return addComment(fresh, body, { id, at: nowIso(), replyTo: parent?.id, title: str(flags, '--title'), by: callerOf(flags) })
      }, isFolderSettingsPath(page))
      const comments = readComments(content)
      const added = comments.find((c) => c.id === id)
      io.stdout(`${added === undefined ? id : label(comments, added)} added to ${page}\n`)
      return
    }
    case 'comments': {
      const all = readComments((await readPage(page)).content)
      const comments = flags.has('--open') ? openOnly(all) : all
      io.stdout(flags.has('--json') ? `${JSON.stringify(threadsOf(comments), null, 2)}\n` : comments.length === 0 ? `no comments on ${page}\n` : `${listing(comments)}\n`)
      return
    }
    case 'edit': {
      const ref = args[1]
      if (ref === undefined) throw new Usage('edit needs a comment (#3, #3.1, or its id)')
      const body = await bodyOf(flags, io)
      let name = ref
      await transformOnDisk(page, (fresh) => {
        const { comments, target } = callerOwned(fresh, ref, page, callerOf(flags))
        name = label(comments, target)
        return editComment(fresh, target.id, body, nowIso(), str(flags, '--title') ?? target.title ?? '')
      })
      io.stdout(`${name} edited\n`)
      return
    }
    case 'delete': {
      const ref = args[1]
      if (ref === undefined) throw new Usage('delete needs a comment (#3, #3.1, or its id)')
      let receipt = ref
      await transformOnDisk(page, (fresh) => {
        const { comments, target } = callerOwned(fresh, ref, page, callerOf(flags))
        const replies = comments.filter((c) => c.reply_to === target.id).length
        receipt = `${label(comments, target)} deleted${replies === 0 ? '' : ` (and ${replies} ${replies === 1 ? 'reply' : 'replies'})`}`
        return deleteComment(fresh, target.id)
      })
      io.stdout(`${receipt}\n`)
      return
    }
    case 'resolve': {
      const ref = args[1]
      if (ref === undefined) throw new Usage('resolve needs a comment (#3, #3.1, or its id)')
      const reopen = flags.has('--reopen')
      let receipt = ref
      await transformOnDisk(page, (fresh) => {
        const { comments, target } = named(fresh, ref, page)
        receipt = `${label(comments, target)} ${reopen ? 'reopened' : 'resolved'}`
        return setResolved(fresh, target.id, reopen ? null : nowIso(), callerOf(flags))
      })
      io.stdout(`${receipt}\n`)
      return
    }
    case 'id': {
      const root = await idVault(dirname(page))
      if (root === null) throw new Error(`${page}'s vault does not give its pages IDs (turn on "Give this vault's pages IDs" in the app's Settings)`)
      const { letters } = await vaultIds(root)
      const { properties, error } = parseFrontmatter(splitFrontmatter((await readPage(page)).content).frontmatter)
      // An ID of this vault (YAZ-2677 R5), printed as the app writes it; any other `id` is another tool's (R7).
      let id = vaultPageId(properties[PAGE_ID_KEY], letters)
      if (id === undefined) {
        // The sweep's own refusals (`vaultIndex/idSweep.ts`), each given its reason; `giveId` checks them again on the bytes it writes against.
        if (error !== undefined) throw new Error('the properties block does not parse (invalid)')
        // The number the app would give (R20, S40): from the same door, with this Mac's one count
        // file. The command holds no index, so the door scans the vault for its highest number.
        id = await giveId(page, undefined, letters, nextId(root))
        if (id === undefined) throw new Error(`${page} changed while it was being given an id — run this again`)
      }
      io.stdout(`${id}\n`)
      return
    }
    case 'links': {
      const root = await idVault(dirname(page))
      if (root === null) throw new Error(`${page}'s vault does not use IDs, so there are no ID links to list`)
      const { letters } = await vaultIds(root)
      /** `value` as an ID of this vault (YAZ-2677 R5, S92): a number ID or an old ID; a name is none. */
      const own = (value: unknown): string[] => {
        const id = vaultPageId(value, letters)
        return id === undefined ? [] : [id]
      }
      const { links, properties } = await scanFile(root, page)
      const linked = links.flatMap(own)
      const ids = [...new Set([...linked, ...alsoIn(properties).flatMap(own)])]
      const held = folderBlocks(properties).map(([id]) => id)
      // The vault as the app's index sees it (the same walk, the same scan). In path order, so of two pages sharing an id — a copy the sweep has not met — the one named is the sweep's first choice too.
      const files: string[] = []
      if (ids.length > 0 || held.length > 0) await walk(root, files)
      const records = [...(await scanAll(root, files)).values()].sort((a, b) => (a.path < b.path ? -1 : 1))
      // A card's ID names the card (YAZ-5030), in a card file or in a page; IDs come from one counter, so a page's own ID is never a card's.
      const resolveCard = makeCardResolver(records, letters)
      // Each id with the title (YAZ-2420 🔒 D14) and the real path of what it names now.
      const rows = ids.map((id): { id: string; kind: 'page' | 'card' | 'folder' | 'missing'; title?: string; path?: string } => {
        const r = records.find((o) => vaultPageId(o.id, letters) === id)
        if (r === undefined) {
          const card = resolveCard(id)
          const holder = card === null ? undefined : records.find((o) => o.path === card.path)
          return card === null || holder === undefined ? { id, kind: 'missing' } : { id, kind: 'card', title: card.title, path: vaultPath(holder) }
        }
        // A folder's id is carried by its `.folder.md`; what it names is the folder.
        if (isFolderSettingsPath(r.path)) return { id, kind: 'folder', title: r.title, path: r.folder }
        // A page turned into a card file keeps its `id:` (YAZ-5037 pick 6): that ID names the card file.
        return { id, kind: r.kind === 'card' ? 'card' : 'page', title: r.title, path: vaultPath(r) }
      })
      const line = (r: (typeof rows)[number]) =>
        `${r.id}  ${r.kind === 'missing' ? '(missing)' : `${r.title}  ${r.kind !== 'folder' ? r.path : `${r.path}/${linked.includes(r.id) ? '' : '  (also in)'}`}`}`
      // The folders the page holds values for (`in`, D19), apart from its links: a block whose id no folder has is its id alone.
      const blocks = held.map((id): { id: string; title?: string; path?: string } => {
        const folder = records.find((o) => o.id !== undefined && vaultPageId(o.id, letters) === vaultPageId(id, letters) && isFolderSettingsPath(o.path))
        return folder === undefined ? { id } : { id, title: folder.title, path: folder.folder }
      })
      const listed = rows.length === 0 ? `no ids on ${page}\n` : `${rows.map(line).join('\n')}\n`
      const values = blocks.length === 0 ? '' : `\nin:\n${blocks.map((b) => (b.path === undefined ? b.id : `${b.id}  ${b.title}  ${b.path}/`)).join('\n')}\n`
      io.stdout(flags.has('--json') ? `${JSON.stringify({ links: rows, in: blocks }, null, 2)}\n` : listed + values)
      return
    }
    default:
      throw new Usage(`unknown command: ${verb}`)
  }
}

/** The program: resolves to the exit code (0 done · 1 refused or failed · 2 usage). */
export async function main(argv: readonly string[], io: Io): Promise<number> {
  // Navigation through the running app (YAZ-4502): its own resources, so no command above changes.
  if (isAutomationCommand(argv)) return runAutomation(argv, io)
  try {
    await run(argv, io)
    return 0
  } catch (err) {
    if (err instanceof Usage || err instanceof CardUsageError || err instanceof BoardUsageError) {
      io.stderr(`${err.message}\n${USAGE}\n`)
      return 2
    }
    io.stderr(`${err instanceof Error ? err.message : String(err)}\n`)
    return 1
  }
}
