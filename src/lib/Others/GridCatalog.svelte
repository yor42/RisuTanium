<script lang="ts">
    import { onDestroy, setContext, tick, untrack } from "svelte";
    import { afterFlush } from "../../ts/afterFlush";
    import { v4 } from "uuid";
    import { archivedMemberIds, changeChar, getCharImage, removeChar, supersedeChangeChar, trashCharacters, type ChangeCharOutcome } from "../../ts/characters";
    import { copyOrder, foldersLost, postOrderUndo, postTrashUndo, type OrderCopy, type OrderUndoKind } from "../../ts/libraryUndo";
    import { namedRestoreFailureText, restoreFailureName } from "../../ts/process/coldRestoreText";
    import { useCharImageLookups } from "../../ts/media/charImageLookups";
    import { isAndroidTransport } from "../../ts/storage/tauriByteTransport";
    import { checkCharOrder } from "src/ts/globalApi.svelte";
    import { alertConfirm, alertError, alertNormal, alertSelect, alertToast } from "src/ts/alert";
    import { get } from "svelte/store";
    import { heldSaveStore } from "src/ts/storage/saveHold";
    import { checkOrder, repairOrder, type OrderPlace } from "./orderCheck";
    import { resolveLiveTarget } from "../../ts/cardUpdate";
    import { runBulkDuplicate, runBulkExport } from "../../ts/characterBulk";
    import { cardUpdateRefusalText, runCardUpdate } from "../../ts/cardUpdateFlow";
    import { selectFileByDom } from "../../ts/util";
    import { openManager } from "../../ts/manager/managerOpen";
    import { pageStorageModeStore } from "../../ts/storage/pageStorageMode";
    import { utilityVisible } from "../Utility/utilityGate";
    import { charMetaEntry, charMetaIndex } from "../../ts/characterMeta";
    import { announceCharMetaUnreadable } from "../../ts/characterMetaNotice";
    import { clearLibraryThumbnail, pickLibraryThumbnail } from "../../ts/characterMetaThumb";
    import { libraryThumbOf, metaMenuActions } from "./charMetaMenu";
    import CharacterMemoDialog from "./CharacterMemoDialog.svelte";
    import CharacterLogDialog from "./CharacterLogDialog.svelte";
    import { logRows } from "src/ts/characterMetaLog";
    import { DBState } from 'src/ts/stores.svelte';
    import { ArrowLeft, User, Users, LayoutPanelLeftIcon, TrashIcon, FolderIcon, FolderOpenIcon, FolderPlusIcon, FolderInputIcon, PencilIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon } from "@lucide/svelte";
    import { selectedCharID } from "../../ts/stores.svelte";
    import TextInput from "../UI/GUI/TextInput.svelte";
    import Button from "../UI/GUI/Button.svelte";
    import { language } from "src/lang";
    import { parseMultilangString } from "src/ts/util";
    import CharacterSimpleList, { type LibraryStudio } from "./CharacterSimpleList.svelte";
    import CharacterTrashList from "./CharacterTrashList.svelte";
    import CharacterDescription from "./CharacterDescription.svelte";
    import CharacterWindow from "./CharacterWindow.svelte";
    import CharListAvatar from "./CharListAvatar.svelte";
    import CharacterNameRow, { replyStateContext, type CharacterReplyState } from "./CharacterNameRow.svelte";
    import CharacterReplyStop from "./CharacterReplyStop.svelte";
    import ReplyStopButton from "./ReplyStopButton.svelte";
    import { GRID_HOME, GRID_SMALL, LIST_ROW_FALLBACK_PX, gridSectionRows, listRows } from "./charListRows";
    import { buildGridEntries, folderTileClass, type GridEntry, type SortMode } from "./charListOrder";
    import { loadGridSort, loadLibraryTab, parseGridSort, saveGridSort, saveLibraryTab } from "./gridMemory";
    import SelectInput from "../UI/GUI/SelectInput.svelte";
    import { loadOpenFolders, saveOpenFolders } from "../SideBars/railMemory";
    import { clickedButton, clickedLink, selectedInside } from "src/ts/gui/descriptionMarkdown";
    import { SvelteMap, SvelteSet } from "svelte/reactivity";
    import { createCharacterSearch } from "src/ts/gui/characterSearch.svelte";
    import { keyEventBlocked, keysBlockedNow } from "src/ts/keyEventBlocked";
    import { folderEntryAt, foldersDissolvedBy, groupIntoFolder, moveManyToGap, refKey, type DissolvedFolder, type FolderRef, type Gap, type ItemRef, type OrderEntry } from "../SideBars/sidebarOrder";
    import { RailDrag, type RailHost } from "../SideBars/railDrag";
    import { bindRail, type RailBinding } from "../SideBars/railBinding";
    import { GRID_TOUCH_MERGE_DWELL_MS, TOUCH_SLOP_PX } from "../SideBars/railConstants";
    import { computeLayout, type LayoutItem } from "../SideBars/railLayout";
    import type { RailGeometry } from "../SideBars/railResolver";
    import { NO_TARGET, type Target } from "../SideBars/railTarget";
    import { actingPicks, canEdit, chooseRowForms, dragPlan, gestureRef, groupPlan, menuPlan, moveIntoFolder, moveToFolderPlan, resolvePicked, samePick, stalePickedKeys, type DragPlan, type Picked, type RowMeasure } from "./charListEdit";
    import { runFolderMenu, type FolderMenuTarget } from "../SideBars/folderMenu";
    import { appendGap, buildDropModel, gapOf, resolveGridTarget, zoneCandidateAt as gridZoneCandidateAt, type GridDropModel, type GridResolved, type GridSlot } from "./gridDrop";
    import { directionOfKey, gridFocusTarget, gridKeyMove, tileKeyOfRef } from "./gridKeyboard";
    import type { MoveDirection, PositionInfo } from "../SideBars/railKeyboard";
    import { tileKeyAt, type GridGeometry } from "./gridTarget";
    import { registerBackHandler } from "../../ts/backHandlers";
    import { pageCovered } from "../../ts/alertPrompts";
    import { shellEligible } from "../../ts/chatShell/shellSwitch.svelte";
    import { switchCharacter } from "../../ts/chatShell/switchTarget.svelte";
    import { recordCaughtError } from "../../ts/caughtErrors";
    import HomeEmptyHero from "../UI/Home/HomeEmptyHero.svelte";
    import { hasLiveCharacter } from "../UI/Home/homeEmpties";
    import { isGeneratingIn, stopRepliesOf } from "../../ts/process/chatOrigin";
    import { replyMarkOf, type ReplyMarkKind } from "../../ts/process/replyMarks";
    import type { character, groupChat } from "../../ts/storage/database.svelte";

    // What a tile or row shows of the character's replies. A read of its own chats' marks and of the registry's version only:
    // a streamed token writes a message, which neither of them reads, so it re-renders no row.
    function replyStateOf(char: character | groupChat | undefined): CharacterReplyState {
        if (!char) {
            return { writing: false, mark: null };
        }
        const writing = isGeneratingIn({ chaId: char.chaId });
        let mark: ReplyMarkKind | null = null;
        for (const chat of char.chats ?? []) {
            const chatMark = replyMarkOf(chat);
            if (chatMark === 'error') {
                return { writing, mark: chatMark };
            }
            mark ??= chatMark;
        }
        return { writing, mark };
    }

    // The rows of the Simple and List views and the Trash list draw this through their name row; a trashed character shows none.
    // The lookup resolves to the first live holder of the id, the slot a scan would find, through one map built per
    // change of the slot order or of a slot's id or trash state, so a row's lookup costs one read however long the list is.
    const liveHolderById = $derived.by(() => {
        const holders = new Map<string, character | groupChat>();
        for (const candidate of DBState.db.characters) {
            if (!candidate || candidate.trashTime || holders.has(candidate.chaId)) {
                continue;
            }
            holders.set(candidate.chaId, candidate);
        }
        return holders;
    });
    setContext(replyStateContext, (chaId: string): CharacterReplyState => replyStateOf(liveHolderById.get(chaId)));
    interface Props {
        endGrid?: any;
        // Passed only by the Home library. Without it no Open in Studio control exists in any tab, as in the
        // App-level grid host.
        studio?: LibraryStudio;
        // 'home' is the library embedded in the Home landing: no Back button, no box or width cap (the Home
        // section bounds the height), and the all-trashed state is one line instead of a second hero. Read
        // once; the host never changes it. 'app' is the App-level grid host.
        variant?: 'app' | 'home';
    }

    let { endGrid = () => {}, studio, variant = 'app' }: Props = $props();
    const homeVariant = untrack(() => variant === 'home');
    // The Home library's tile is the larger square with the name beneath; the App host keeps the 56 px tile.
    const gridMetrics = homeVariant ? GRID_HOME : GRID_SMALL;

    const uid = $props.id();
    // A dark halo behind a folder tile's icon or name keeps it readable over a bright picture.
    const FACE_SHADOW = 'drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]'
    let search = $state('')
    let selected = $state(loadLibraryTab())
    // List tab, per row and keyed by the character's chaId (stable when a removal shifts indices): whether the
    // description is expanded, and whether its clamp currently cuts text off.
    // The toggle shows while either holds, so an expanded row keeps its "Show
    // less" even though an unclamped block no longer overflows.
    const expanded = new SvelteSet<string>()
    const overflowing = new SvelteSet<string>()

    // One search result feeds the header count, the open tab and the embedded
    // simple list. It follows the query after the typing debounce, so all three
    // always show the same matches.
    const found = createCharacterSearch(() => search)

    // The empty library is judged over the unfiltered list, so a query can never produce it; the no-match
    // line needs a landed query (`found.searching`), so it neither shows for a blank query nor during the
    // typing debounce. Simple, Grid and List replace their content with the hero or the line; Trash has
    // its own lines and never shows the hero.
    const libraryEmpty = $derived(!hasLiveCharacter(DBState.db.characters))
    const libraryNoMatch = $derived(!libraryEmpty && found.searching && found.live.length === 0)

    // A card is keyed by its character (`slotKeys`), never by its position, so a removal elsewhere keeps
    // focus, scroll anchor and measured heights on the same character. The map resolves a key to the
    // slot it is at now, in the same derivation as the key list.
    const indexByKey = $derived(new Map(found.live.map((match) => [match.key, match.index])))
    const listRowsNow = $derived(listRows(found.live.map((match) => match.key)))

    // Open folders are shared with the rail and remembered on this device (railMemory), never in the
    // database. The save prunes against every folder id in the order, so a folder with no visible
    // member keeps its state. Only the array reference is read untracked: the loop reads the entries,
    // so the save also re-runs on an in-place edit of the order and rewrites the same set.
    const folderIdsInOrder = (): Set<string> => {
        const ids = new Set<string>()
        for (const entry of untrack(() => DBState.db.characterOrder) ?? []) {
            if (typeof entry === 'object' && entry !== null && typeof entry.id === 'string') {
                ids.add(entry.id)
            }
        }
        return ids
    }
    let openFolders: string[] = $state(loadOpenFolders(folderIdsInOrder()))
    $effect(() => {
        const ids = [...openFolders]
        saveOpenFolders(ids, folderIdsInOrder())
    })
    const openFolderIds = $derived(new Set(openFolders))

    // The Grid's sort is remembered on this device (gridMemory), never in the database. Only "My order"
    // shows folders as tiles; Recent and Name list the live characters flat.
    let sort: SortMode = $state(loadGridSort())
    function chooseSort(value: string) {
        sort = parseGridSort(value)
        saveGridSort(sort)
        // Edit mode works on the saved order, which only "My order" shows.
        if (!canEdit(sort)) {
            exitEdit()
        }
    }

    // The Grid tab's tiles, built once per change: the live characters in the saved order with their
    // folders. The Grid writes the database only through the bulk move to the trash (`trashPicked`, whose
    // `trashCharacters` also edits the order), the group into a new folder (`groupPicked`), the move into a
    // folder (`chooseFolderAndMove`), the repair of the order (`repairOrderNow`, offered by Check order) and the drop of
    // dragged tiles (`commitDrop`) and the keyboard move of one tile (`moveFocusedTile`), which assign characterOrder and repair it as the rail does,
    // and through the folder menu (`runFolderMenu`, the rail's own code): its rename, colour and picture
    // edits each assign characterOrder once and never repair it, the picture's asset is saved before that
    // assignment, Ungroup and Delete -> Keep assign and repair it as the rail does, and Delete -> Trash
    // (`trashFolderMembers`) splices the order in place, repairs it once, stops the members' work, sets
    // their trash time and marks each of them for saving. Mounting,
    // searching, opening folders, choosing a sort, entering and leaving edit mode, selecting and every
    // cancelled or refused action (Cancel in the folder menu included) write nothing, never assign
    // characterOrder and never repair the order; the order is the rail's.
    // A timestamp is read only under Recent. Edit mode (declared here because the entries read it) keeps
    // the folders in a search result; outside it a query is flat.
    let editing = $state(false)
    const entries = $derived(buildGridEntries({
        live: found.live,
        order: DBState.db.characterOrder,
        openFolderIds,
        sort,
        searching: found.searching,
        foldersInSearch: editing,
        nameOf: (index) => DBState.db.characters[index]?.name || language.settingsPage.unnamed,
        interactionOf: (index) => DBState.db.characters[index]?.lastInteraction || 0,
    }))
    const entryByKey = $derived(new Map(entries.map((entry) => [entry.key, entry])))
    // One validation of the per-character meta; a tile and a row read their library thumbnail from it.
    const metaIndex = $derived(charMetaIndex(DBState.db))
    // The character whose memo dialog is open, held as its id and found again in the live list.
    let memoFor: string | null = $state(null)
    const memoTarget = $derived(memoFor === null ? undefined : DBState.db.characters.find((candidate) => candidate && !candidate.trashTime && candidate.chaId === memoFor))
    // The character whose change log dialog is open, held the same way as the memo target.
    let logFor: string | null = $state(null)
    const logTarget = $derived(logFor === null ? undefined : DBState.db.characters.find((candidate) => candidate && !candidate.trashTime && candidate.chaId === logFor))
    // Aborts a running thumbnail render when the screen goes away.
    const thumbAbort = new AbortController()
    onDestroy(() => thumbAbort.abort())
    // The Grid tab builds its rows from the column count its container reports. An open folder is a
    // section of rows of its own.
    const gridRowsFor = (columns: number) => gridSectionRows(entries, columns)

    // A folder tile's picture lookup, kept per instance: `entries` is rebuilt on every toggle and the
    // tile's await block re-runs with it, so a fresh lookup would blank every picture for a moment.
    // The key carries the hide-all-images setting, which the lookup reads, so a flip is a new lookup;
    // a lookup that fails is dropped so the next render asks again.
    // On Android each tile instead holds its own queued read through the lookups (slot = the tile's key, which carries the
    // folder's occurrence), so a large picture waits in the whole-read queue until the tile goes away.
    const pictureLookups = new Map<string, Promise<string>>()
    const holdLookups = useCharImageLookups()
    function folderPicture(slotKey: string, imgFile: string): Promise<string> {
        if (isAndroidTransport()) {
            return holdLookups.get(`folder:${slotKey}`, imgFile, 'thumbcss')
        }
        const key = `${DBState.db.hideAllImages ? 'hidden' : 'shown'}|${imgFile}`
        let lookup = pictureLookups.get(key)
        if (lookup === undefined) {
            const started = getCharImage(imgFile, 'thumbcss')
            lookup = started
            pictureLookups.set(key, started)
            started.catch(() => {
                if (pictureLookups.get(key) === started) {
                    pictureLookups.delete(key)
                }
            })
        }
        return lookup
    }
    // Picking an entry opens the character and leaves the screen, as the
    // simple list does.
    // A reply being written never refuses a pick. In the new shell the switch is quiet and a failed
    // restore ends in the chat frame. With the shell off, a warm pick opens and closes at once; a pick
    // that must restore keeps the grid open with its tile marked and closes it only when `changeChar`
    // selected. A warm pick ends any pending pick first; its throw is reported once, like a cold one.
    function pick(index: number) {
        if (shellEligible()) {
            const entry = DBState.db.characters[index]
            endGrid()
            void switchCharacter(entry)
            return
        }
        const slot = DBState.db.characters[index]
        if (!mustRestore(slot)) {
            dropPendingPick()
            void pickWarm(index)
            endGrid()
            return
        }
        if (index === openingIndex) {
            return
        }
        void beginPendingPick(index, slot)
    }

    //#region pending pick

    // The one pending pick of a slot that must restore. The slot object, its index and its chaId are kept
    // together: the marker follows the object when the list re-indexes, and the index and chaId when the
    // restore's install replaces the object, so the tile stays marked while a restored group's members load.
    type CharacterSlot = (typeof DBState.db.characters)[number]
    let opening = $state.raw<{ slot: CharacterSlot, index: number, chaId: string } | null>(null)
    // Counts the picks and the drops; a continuation acts on `opening` only while its own number is current.
    let pickSeq = 0
    const openingIndex = $derived.by(() => {
        if (opening === null) {
            return -1
        }
        const characters = DBState.db.characters
        const at = characters.indexOf(opening.slot)
        if (at !== -1) {
            return at
        }
        return characters[opening.index]?.chaId === opening.chaId ? opening.index : -1
    })

    // Mirrors the two awaiting branches of `changeChar`: a placeholder, and a group with an archived member.
    function mustRestore(slot: CharacterSlot | undefined): boolean {
        if (!slot) {
            return false
        }
        return !!slot.coldstorage || (slot.type === 'group' && archivedMemberIds(slot).length > 0)
    }

    async function beginPendingPick(index: number, slot: CharacterSlot) {
        const mine = ++pickSeq
        opening = { slot, index, chaId: slot.chaId }
        let outcome: ChangeCharOutcome
        try {
            outcome = await changeChar(index)
        } catch (error) {
            console.error('Grid pick failed:', error)
            recordCaughtError('grid.pick', error)
            if (mine === pickSeq) {
                opening = null
                alertError(namedRestoreFailureText(restoreFailureName(slot), 'unreadable'))
            }
            return
        }
        finishPendingPick(mine, outcome)
    }

    // A warm `changeChar` throws before any await, so no newer pick can start before this catch: every failure
    // is reported. A sequence or generation check here could only be tripped by this pick's own drop.
    async function pickWarm(index: number) {
        try {
            await changeChar(index)
        } catch (error) {
            console.error('Grid pick failed:', error)
            recordCaughtError('grid.pick', error)
            const slot = DBState.db?.characters?.[index]
            alertError(namedRestoreFailureText(slot ? restoreFailureName(slot) : language.errors.coldStorageUnknownCharacterName, 'unreadable'))
        }
    }

    // `selected` closes the host whatever happened to this component meanwhile: in the Home host the
    // selection itself unmounts the library before this runs. Every other outcome leaves the grid open and
    // acts only while it is still the latest pick; the restore has already told the user about a failure.
    function finishPendingPick(mine: number, outcome: ChangeCharOutcome) {
        if (outcome === 'selected') {
            if (mine === pickSeq) {
                opening = null
            }
            endGrid()
            return
        }
        if (mine !== pickSeq) {
            return
        }
        opening = null
    }

    // Leaving the screen or entering edit mode cancels the open: a later landing selects nothing.
    function dropPendingPick() {
        if (opening === null) {
            return
        }
        pickSeq++
        opening = null
        supersedeChangeChar()
    }

    //#endregion

    //#region edit mode

    // Edit mode and its selection are view state of this component: never saved, and gone with it when
    // the screen closes. Every way out clears the selection. A pick holds the object its tile stood for
    // (`charListEdit`), and a tile reads the selection only through `has(key)`, so a toggle repaints
    // that one tile.
    const picks = new SvelteMap<string, Picked>()
    let trashing = $state(false)
    // Whether Group would act on the live selection; the row button and the menu share `groupPlan`.
    const groupAvailable = $derived(groupPlan(picks, entryByKey, DBState.db.characters, DBState.db.characterOrder).ok)
    // Whether Move to folder would act: a pick that can move and a folder tile to move it into. The row
    // button and the menu share `moveToFolderPlan`.
    const moveAvailable = $derived(moveToFolderPlan(picks, entryByKey, DBState.db.characters, DBState.db.characterOrder).ok && entries.some((entry) => entry.kind === 'folder'))
    let checkingOrder = false

    // The edit row has three forms, chosen by `chooseRowForms` (charListEdit): the count as its full
    // localized text or just its number, and Move to trash as its labelled button or an icon. Every input
    // is a stable measure that does not depend on the form shown: the row's own width, the Group button
    // (the icon button has the same size), and invisible absolutely positioned copies of the full text,
    // the number and the labelled button, which take no layout space. The visible count and the visible
    // trash button are never measured.
    let rowEl: HTMLDivElement | undefined = $state()
    let groupBtn: HTMLButtonElement | undefined = $state()
    let moveBtn: HTMLButtonElement | undefined = $state()
    let countProbe: HTMLSpanElement | undefined = $state()
    let numberProbe: HTMLSpanElement | undefined = $state()
    let labelProbe: HTMLSpanElement | undefined = $state()
    let rowMeasure: RowMeasure = $state({ fullWidth: 0, numberWidth: 0, rowWidth: 0, groupWidth: 0, labelWidth: 0, iconWidth: 0, gap: 0 })
    const countFull = $derived(language.othersUi.editSelectedCount(picks.size))
    const rowForms = $derived(chooseRowForms(rowMeasure))
    const countShown = $derived(rowForms.count === 'full' ? countFull : String(picks.size))

    function measureRow() {
        if (!rowEl || !groupBtn || !countProbe || !numberProbe || !labelProbe) {
            return
        }
        const width = (element: Element) => element.getBoundingClientRect().width
        const gap = parseFloat(getComputedStyle(rowEl).columnGap) || 0
        rowMeasure = {
            fullWidth: width(countProbe),
            numberWidth: width(numberProbe),
            rowWidth: width(rowEl),
            // The two icon buttons (Group and Move to folder) and the gap between them count as one item.
            groupWidth: width(groupBtn) + (moveBtn ? width(moveBtn) + gap : 0),
            labelWidth: width(labelProbe),
            iconWidth: width(groupBtn),
            gap,
        }
    }

    // Measured again when the count or the language text changes (the probes' text changes with it).
    $effect(() => {
        void countFull
        void language.othersUi.editMoveToTrash
        void rowEl
        void groupBtn
        void moveBtn
        void countProbe
        void numberProbe
        void labelProbe
        untrack(measureRow)
    })

    // Measured again when the row or any probe changes size. Disconnected when the row goes away.
    $effect(() => {
        const row = rowEl
        const probes = [countProbe, numberProbe, labelProbe, groupBtn, moveBtn]
        if (!row || typeof ResizeObserver === 'undefined') {
            return
        }
        const observer = new ResizeObserver(() => measureRow())
        observer.observe(row)
        for (const probe of probes) {
            if (probe) {
                observer.observe(probe)
            }
        }
        return () => observer.disconnect()
    })

    // Counts the ways a waiting drop confirmation is overtaken: leaving edit mode (Done, Escape, a tab or
    // sort switch) and closing the screen. A drop captures it before it asks and writes only if it is
    // unchanged after the answer.
    let dropGeneration = 0
    // The polite live region after a drop: cleared and committed before the new text is set, so the
    // same message twice is read twice.
    let liveText = $state('')
    let announceToken = 0
    async function announce(text: string) {
        const token = ++announceToken
        liveText = ''
        await tick()
        if (token === announceToken) {
            liveText = text
        }
    }

    function exitEdit() {
        editing = false
        enterGeneration++
        groupGeneration++
        dropGeneration++
        announceToken++
        liveText = ''
        picks.clear()
    }

    function togglePick(entry: GridEntry) {
        if (picks.has(entry.key)) {
            picks.delete(entry.key)
            return
        }
        const picked = resolvePicked(entry, DBState.db.characters, DBState.db.characterOrder)
        if (picked) {
            picks.set(entry.key, picked)
        }
    }

    // Under Recent or Name the button and the long press switch to My order first (a view setting
    // remembered on this device), then enter.
    // A press that switched the sort scrolls once, after the switch, so the held tile (or the folder
    // tile that now stands for it) is in view; a press under My order scrolls nothing. The count
    // invalidates a continuation that a later enter or exit has overtaken.
    let enterGeneration = 0
    function enterEdit(held?: GridEntry) {
        dropPendingPick()
        const switched = !canEdit(sort)
        if (switched) {
            chooseSort('order')
        }
        editing = true
        if (held && !picks.has(held.key)) {
            togglePick(held)
        }
        if (switched && held) {
            void scrollToHeld(held, ++enterGeneration)
        }
    }

    // The row of the grid that shows `key`, from the window's own rows and layout, so it does not
    // depend on which rows are mounted.
    function rowIndexOf(key: string): number {
        const geometry = geometryNow()
        return geometry ? geometry.rows.findIndex((row) => row.cards.includes(key)) : -1
    }

    // Runs once the My order rows are laid out (the window has reset its scroll by then). The held
    // key's row wins; a member of a closed folder has none, so its folder's tile row stands in. A
    // row that is already fully in view, or none at all, leaves the scroll alone.
    async function scrollToHeld(held: GridEntry, generation: number) {
        try {
            await afterFlush()
            const geometry = geometryNow()
            if (generation !== enterGeneration || !editing || sort !== 'order' || !gridScroller || !geometry) {
                return
            }
            let index = rowIndexOf(held.key)
            if (index < 0 && held.kind === 'char' && held.folderId !== undefined) {
                const folderTile = entries.find((entry) => entry.kind === 'folder' && entry.id === held.folderId)
                index = folderTile ? rowIndexOf(folderTile.key) : -1
            }
            if (index < 0) {
                return
            }
            centreRowIfHidden(geometry, index, gridScroller)
        } catch (error) {
            console.error('Grid scroll to the held tile failed:', error)
            recordCaughtError('grid.scrollToHeld', error)
        }
    }

    // Centres row `index` unless it is already fully in view.
    function centreRowIfHidden(geometry: GridGeometry, index: number, scroller: HTMLDivElement) {
        const top = geometry.layout.offsets[index]
        const height = geometry.layout.heights[index]
        const view = scroller.clientHeight
        const scrollTop = host.getScrollTop()
        if (top >= scrollTop && top + height <= scrollTop + view) {
            return
        }
        host.setScrollTop(top + height / 2 - view / 2)
    }

    // After a group, the new folder tile stands where the first picked tile was, which can be far from
    // the view: scroll to it once if it is not fully visible. Under search there is no folder tile (the
    // results are flat), so nothing scrolls. Done, a sort change, a newer action or leaving the tab
    // bumps the count and cancels the continuation.
    let groupGeneration = 0
    async function scrollToNewFolder(id: string, generation: number) {
        try {
            await afterFlush()
            const geometry = geometryNow()
            if (generation !== groupGeneration || !editing || sort !== 'order' || !gridScroller || !geometry) {
                return
            }
            const index = rowIndexOf(refKey({ kind: 'folder', id, occurrence: 0 }))
            if (index < 0) {
                return
            }
            centreRowIfHidden(geometry, index, gridScroller)
        } catch (error) {
            console.error('Grid scroll to the new folder failed:', error)
            recordCaughtError('grid.scrollToNewFolder', error)
        }
    }

    function selectTab(tab: number) {
        if (tab !== selected) {
            exitEdit()
        }
        selected = tab
        saveLibraryTab(tab)
    }

    // A pick whose tile is gone or now stands for another object leaves the selection, so an action
    // never reaches a character the user cannot see or a look-alike that took the slot.
    $effect(() => {
        // No pick, nothing to drop: the entries stay unbuilt until the Grid tab needs them.
        if (picks.size === 0) {
            return
        }
        const stale = stalePickedKeys(picks, entryByKey, DBState.db.characters, DBState.db.characterOrder)
        if (stale.length > 0) {
            untrack(() => {
                for (const key of stale) {
                    picks.delete(key)
                }
            })
        }
    })

    // Escape leaves edit mode, but not while an alert covers the page (it closes that alert) and not
    // from a text field (the search box keeps the key).
    $effect(() => {
        if (!editing) {
            return
        }
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || keyEventBlocked(event)) {
                return
            }
            const target = event.target
            if (target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'))) {
                return
            }
            exitEdit()
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    })

    // Android Back leaves edit mode while it lasts, but not while a dialog covers the page (Back then
    // behaves as without the Grid). Unregistered on leaving edit mode and with the component.
    $effect(() => {
        if (!editing) {
            return
        }
        return registerBackHandler(() => {
            if (pageCovered()) {
                return false
            }
            exitEdit()
            return true
        })
    })

    // The picks are resolved in this synchronous stretch, before the confirmation; the action checks
    // them again by identity after it.
    async function trashPicked() {
        if (trashing) {
            return
        }
        groupGeneration++
        const acting = actingPicks(picks, entryByKey, DBState.db.characters, DBState.db.characterOrder)
        if (acting.characters.length === 0 && acting.folders.length === 0) {
            return
        }
        trashing = true
        try {
            if (await trashCharacters(acting, { onTrashed: postTrashUndo }) > 0) {
                picks.clear()
            }
        } finally {
            trashing = false
        }
    }

    // The one write of the Grid besides the trash: the rail's assignment and repair of the saved order.
    // An operation that changes nothing writes nothing.
    function applyGridOrderChange(change: (order: typeof DBState.db.characterOrder) => typeof DBState.db.characterOrder): boolean {
        const current = DBState.db.characterOrder
        if (current === undefined) {
            return false
        }
        const next = change(current)
        if (next === current) {
            return false
        }
        DBState.db.characterOrder = next
        checkCharOrder()
        return true
    }

    // Groups the live selection into one new folder, closed, at the first picked tile's place. The picks
    // are resolved against the live order and entries at this moment (a menu may have waited), never
    // from anything captured earlier. A folder the group dissolved leaves the open set, as an ungroup
    // does in the rail. The selection is cleared and edit mode stays.
    function groupPicked() {
        const plan = groupPlan(picks, entryByKey, DBState.db.characters, DBState.db.characterOrder)
        if (!plan.ok) {
            return
        }
        groupGeneration++
        const spec = { id: v4(), name: language.sidebarUi.defaultFolderName }
        const idsBefore = folderIdsInOrder()
        const orderBefore = copyOrder(DBState.db.characterOrder)
        if (!applyGridOrderChange((order) => groupIntoFolder(order, plan.sources, spec))) {
            return
        }
        const orderAfter = copyOrder(DBState.db.characterOrder)
        const idsAfter = folderIdsInOrder()
        for (const id of idsBefore) {
            const at = openFolders.indexOf(id)
            if (!idsAfter.has(id) && at !== -1) {
                openFolders.splice(at, 1)
            }
        }
        postOrderUndo('grouped', orderBefore, orderAfter)
        picks.clear()
        void scrollToNewFolder(spec.id, groupGeneration)
    }

    // Moves the picked characters to the end of a folder chosen from the folder tiles on screen, in pick
    // order. A folder pick is never moved and is counted with any pick that has no order entry in one
    // notice. The picks and the folder are resolved again after the answer, because the order may have
    // changed while the list was open; the snapshot for Undo is taken before the write. The caller holds
    // the menu guard.
    async function chooseFolderAndMove() {
        const targets = entries.flatMap((entry) => entry.kind === 'folder' ? [entry] : [])
        if (!moveToFolderPlan(picks, entryByKey, DBState.db.characters, DBState.db.characterOrder).ok || targets.length === 0) {
            return
        }
        const labels = [...targets.map((target) => target.name || language.sidebarUi.defaultFolderName), language.cancel]
        const answer = parseInt(await alertSelect(labels, undefined, { cancel: String(labels.length - 1) }))
        const chosen = targets[answer]
        const target = chosen ? entryByKey.get(chosen.key) : undefined
        if (!chosen || target?.kind !== 'folder' || target.id !== chosen.id) {
            return
        }
        const plan = moveToFolderPlan(picks, entryByKey, DBState.db.characters, DBState.db.characterOrder)
        if (!plan.ok) {
            if (plan.skipped > 0) {
                alertToast(language.othersUi.editMoveSkipped(plan.skipped))
            }
            return
        }
        groupGeneration++
        const orderBefore = copyOrder(DBState.db.characterOrder)
        let moved = 0
        if (applyGridOrderChange((order) => {
            const result = moveIntoFolder(order, plan.sources, target.ref)
            moved = result.moved
            return result.order as typeof order
        })) {
            postOrderUndo('movedIntoFolder', orderBefore, copyOrder(DBState.db.characterOrder), moved)
            picks.clear()
        }
        if (plan.skipped > 0) {
            alertToast(language.othersUi.editMoveSkipped(plan.skipped))
        }
    }

    async function moveToFolderPicked() {
        if (menuOpen) {
            return
        }
        menuOpen = true
        try {
            await chooseFolderAndMove()
        } finally {
            menuOpen = false
        }
    }

    // Duplicate and Export resolve the picks again at this moment, after the menu answer; the caller holds the
    // menu guard, so no second bulk action starts while one runs. The selection is cleared and edit mode stays.
    async function duplicatePicked() {
        const acting = actingPicks(picks, entryByKey, DBState.db.characters, DBState.db.characterOrder)
        if (acting.characters.length === 0 && acting.folders.length === 0) {
            return
        }
        await runBulkDuplicate(acting)
        picks.clear()
    }

    // A dismissed format, confirm or save dialog wrote nothing and keeps the selection; so does a cancelled or
    // failed run, which the export's own card reports.
    async function exportPicked() {
        const acting = actingPicks(picks, entryByKey, DBState.db.characters, DBState.db.characterOrder)
        if (acting.characters.length === 0 && acting.folders.length === 0) {
            return
        }
        if ((await runBulkExport(acting)).outcome === 'done') {
            picks.clear()
        }
    }

    function describePlace(place: OrderPlace): string | null {
        return place.kind === 'root' ? null : (place.name || language.sidebarUi.defaultFolderName)
    }

    // Reports the stored order's problems; a repair is offered only when it would change something. Nothing
    // runs while saving holds, and the repair re-checks that at the write.
    async function checkOrderNow() {
        if (checkingOrder) {
            return
        }
        checkingOrder = true
        try {
            const result = checkOrder({ order: DBState.db.characterOrder ?? [], characters: DBState.db.characters, savingHeld: savingHeld() })
            if (!result.ok) {
                alertNormal(language.othersUi.orderCheckSaving)
                return
            }
            const { ghosts, duplicates, sameName } = result.report
            if (ghosts.length === 0 && duplicates.length === 0 && sameName.length === 0 && !result.repairable) {
                alertNormal(language.othersUi.orderCheckClean)
                return
            }
            const text = language.othersUi.orderCheckReport({
                ghosts: ghosts.length,
                duplicates: duplicates.map((item) => ({ name: item.name || item.id, places: item.places.map(describePlace) })),
                sameName: sameName.map((item) => ({ name: item.name, count: item.chaIds.length })),
            }, result.repairable)
            if (!result.repairable) {
                alertNormal(text)
                return
            }
            if (await alertConfirm(text)) {
                repairOrderNow()
            }
        } finally {
            checkingOrder = false
        }
    }

    // Whether the save loop is waiting on a character (`heldSaveStore`); the order is then neither checked nor repaired.
    const savingHeld = () => get(heldSaveStore).length > 0

    function repairOrderNow() {
        const orderBefore = copyOrder(DBState.db.characterOrder)
        let held = false
        const changed = applyGridOrderChange((order) => {
            const repaired = repairOrder({ order, characters: DBState.db.characters, savingHeld: savingHeld() })
            if (!repaired.ok) {
                held = true
                return order
            }
            return repaired.order as typeof order
        })
        if (held) {
            alertNormal(language.othersUi.orderCheckSaving)
            return
        }
        if (changed) {
            postOrderUndo('repaired', orderBefore, copyOrder(DBState.db.characterOrder))
        }
    }

    // The one character the selection holds when the Home library offers Open in Studio for it: exactly
    // one pick, a character, and Studio can open its slot now. Held as the object, never as an index.
    function studioPick(): { key: string, char: character | groupChat } | null {
        if (!studio || picks.size !== 1) {
            return null
        }
        const [key, picked] = [...picks][0]
        if (picked.kind !== 'char' || !studio.available(DBState.db.characters.indexOf(picked.char))) {
            return null
        }
        return { key, char: picked.char }
    }

    // The one character the selection holds when the menu offers Update from file: exactly one pick, a character
    // that is not a group. Held as the list object, never as an index; the update finds its slot again by identity.
    function updatePick(): character | null {
        if (picks.size !== 1) {
            return null
        }
        const [, picked] = [...picks][0]
        if (picked.kind !== 'char' || picked.char.type === 'group') {
            return null
        }
        return picked.char
    }

    // The one character or group the selection holds when the menu offers the memo and library thumbnail entries: exactly
    // one pick that is not a folder. Held as the list object, never as an index; each action finds it again by identity.
    function metaPick(): character | groupChat | null {
        if (picks.size !== 1) {
            return null
        }
        const [, picked] = [...picks][0]
        return picked.kind === 'char' ? picked.char : null
    }

    // Set library thumbnail: the guard is released before the native chooser, the character is found again by identity after
    // it, and a render still running when the screen closes is aborted.
    async function setLibraryThumb(target: character | groupChat) {
        const files = await selectFileByDom(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'], 'single')
        if (!files || files.length === 0 || !DBState.db.characters.includes(target)) {
            return
        }
        await pickLibraryThumbnail(target.chaId, files[0], undefined, thumbAbort.signal)
    }

    // The control the menu was opened from, for Studio to return focus to; the tile if it is still drawn.
    function tileOpener(key: string): HTMLElement {
        const tile = Array.from(gridScroller?.querySelectorAll('[data-charlist-key]') ?? []).find((el) => el.getAttribute('data-charlist-key') === key)
        return tile?.querySelector('button') ?? gridScroller ?? document.body
    }

    // The choices are fixed when the menu opens and the chosen index is read against that list, so an
    // availability change while the menu waits cannot turn one choice into another. Open in Studio is the
    // exception in what it reads after the answer: the slot of its character is found again by identity,
    // and Studio must still be able to open it, because the list may have changed while the menu waited.
    let menuOpen = false
    async function openBulkMenu() {
        if (menuOpen) {
            return
        }
        menuOpen = true
        // Update from file releases the guard before the native file chooser, as the folder menu does.
        let released = false
        try {
            const actions: ('studio' | 'update' | 'assistant' | 'memo' | 'log' | 'thumbSet' | 'thumbClear' | 'group' | 'move' | 'duplicate' | 'export' | 'trash' | 'cancel')[] = []
            const labels: string[] = []
            const toStudio = studioPick()
            if (toStudio) {
                actions.push('studio')
                labels.push(language.studioOpenIn)
            }
            const toUpdate = updatePick()
            if (toUpdate) {
                actions.push('update')
                labels.push(language.cardUpdate.menuUpdate)
            }
            // Make an assistant: the same one-character pick as Update, on a page that offers Utility. An archived pick is
            // read by the manager, so it is offered like a live one.
            const toAssistant = utilityVisible(get(pageStorageModeStore)) ? updatePick() : null
            if (toAssistant) {
                actions.push('assistant')
                labels.push(language.utility.manager.fromCharacter.gridMenu)
            }
            const toMeta = metaPick()
            const metaLabels = { memo: language.charMemoMenu, log: language.charLogMenu, thumbSet: language.charThumbSetMenu, thumbClear: language.charThumbClearMenu }
            for (const action of metaMenuActions({ pickCount: picks.size, pickIsCharacter: toMeta !== null, hasThumb: toMeta !== null && libraryThumbOf(metaIndex, toMeta.chaId) !== undefined })) {
                actions.push(action)
                labels.push(metaLabels[action])
            }
            if (groupAvailable) {
                actions.push('group')
                labels.push(language.othersUi.editGroup)
            }
            if (moveAvailable) {
                actions.push('move')
                labels.push(language.othersUi.editMoveToFolder)
            }
            if (actingPicks(picks, entryByKey, DBState.db.characters, DBState.db.characterOrder).characters.some((char) => char.type !== 'group')) {
                actions.push('duplicate')
                labels.push(language.charDuplicateMenu)
            }
            if (picks.size > 0) {
                actions.push('export')
                labels.push(language.charBulkExportMenu)
            }
            actions.push('trash', 'cancel')
            labels.push(language.othersUi.editMoveToTrash, language.cancel)
            const chosen = actions[parseInt(await alertSelect(labels, undefined, { cancel: String(labels.length - 1) }))]
            if (chosen === 'studio' && toStudio) {
                const index = DBState.db.characters.indexOf(toStudio.char)
                if (index !== -1 && studio?.available(index)) {
                    studio.open(index, tileOpener(toStudio.key))
                }
            }
            else if (chosen === 'update' && toUpdate) {
                const target = resolveLiveTarget(toUpdate, toUpdate.chaId)
                if ('reason' in target) {
                    alertNormal(cardUpdateRefusalText(target.reason))
                }
                else {
                    menuOpen = false
                    released = true
                    const files = await selectFileByDom(['*'], 'single')
                    if (files && files.length > 0) {
                        await runCardUpdate(toUpdate, files[0])
                    }
                }
            }
            else if (chosen === 'assistant' && toAssistant) {
                openManager({ tab: 'assistants', fromCharacterId: toAssistant.chaId })
            }
            else if (chosen === 'memo' && toMeta) {
                if (DBState.db.characters.includes(toMeta)) {
                    memoFor = toMeta.chaId
                }
            }
            else if (chosen === 'log' && toMeta) {
                if (DBState.db.characters.includes(toMeta)) {
                    logFor = toMeta.chaId
                }
            }
            else if (chosen === 'thumbSet' && toMeta) {
                if (metaIndex.kind === 'unreadable') {
                    announceCharMetaUnreadable()
                }
                else if (DBState.db.characters.includes(toMeta)) {
                    menuOpen = false
                    released = true
                    await setLibraryThumb(toMeta)
                }
            }
            else if (chosen === 'thumbClear' && toMeta) {
                if (DBState.db.characters.includes(toMeta)) {
                    clearLibraryThumbnail(toMeta.chaId)
                }
            }
            else if (chosen === 'group') {
                groupPicked()
            }
            else if (chosen === 'move') {
                await chooseFolderAndMove()
            }
            else if (chosen === 'duplicate') {
                await duplicatePicked()
            }
            else if (chosen === 'export') {
                await exportPicked()
            }
            else if (chosen === 'trash') {
                void trashPicked()
            }
        } finally {
            if (!released) {
                menuOpen = false
            }
        }
    }

    // The folder menu is the rail's own (`runFolderMenu`); the Grid supplies where its writes go. It shares
    // `menuOpen` with the bulk menu, so one menu is up at a time. The guard is released just before the
    // native file chooser opens, which settles only on a file or a cancel and might not on every platform,
    // so a chooser that never answers cannot disable the menus. `released` belongs to this chain: when the
    // chain ends it clears the guard only if it still holds it, never one a newer menu has taken since.
    // The field-edit wrapper runs synchronously around the one assignment: the folder is picked again in
    // the same stretch as the write (an edited folder is a new object and the stale-pick effect would
    // drop its pick), and only if it is still picked at that instant, so a selection the user cleared
    // meanwhile (Done, a tap, a merge) is not brought back. It always calls `write()`.
    async function openFolderMenu(target: FolderMenuTarget) {
        if (menuOpen) {
            return
        }
        menuOpen = true
        let released = false
        try {
            await runFolderMenu(target, {
                applyOrderChange: (change) => {
                    applyGridOrderChange(change)
                },
                closeFolder: (id) => {
                    const at = openFolders.indexOf(id)
                    if (at !== -1) {
                        openFolders.splice(at, 1)
                    }
                },
                beforeFilePicker: () => {
                    menuOpen = false
                    released = true
                },
                wrapFieldWrite: (write) => {
                    const kept = keptPickedFolders([])
                    write()
                    repickKeptFolders(kept)
                },
                exportFolder: exportPicked,
            })
        } finally {
            if (!released) {
                menuOpen = false
            }
        }
    }

    // A hold released in place, a right-click and the context-menu key all arrive here. An unselected
    // tile joins the selection first; a selected one stays as it is. A folder alone in the selection then
    // opens the folder menu; any other selection opens the bulk menu for the whole selection.
    function openTileMenu(key: string) {
        const entry = entryByKey.get(key)
        if (!entry || !editing || sort !== 'order') {
            return
        }
        if (!picks.has(key)) {
            togglePick(entry)
        }
        if (!picks.has(key)) {
            return
        }
        const plan = menuPlan(picks, entryByKey, DBState.db.characters, DBState.db.characterOrder)
        if (plan.kind === 'folder') {
            void openFolderMenu({ ref: plan.ref, id: plan.id, name: plan.name })
        }
        else {
            void openBulkMenu()
        }
    }

    // A touch long press on a tile in normal mode enters edit mode with that tile selected; in edit mode
    // a 500 ms hold lifts a tile and a mouse drag starts after 5 px. The rail's gesture machine does the
    // timing, the slop, the click suppression after the hold and the Android context-menu guard; the Grid
    // supplies where a press lands and what a pointer position would drop (its two-dimensional geometry,
    // `gridDrop`). A drag has a target only in a session that began in edit mode (`drag.enabled`), so the
    // press that enters edit mode never drops, and only after a touch has travelled (a hold released in
    // place keeps opening the tile menu). The one write is `commitDrop`.
    let gridWindow: ReturnType<typeof CharacterWindow> | undefined = $state()
    let gridScroller: HTMLDivElement | null = null
    let binding: RailBinding | null = null
    let pressedKey: string | null = null
    let lifted = false
    // Once the hold has entered edit mode the gesture runs to its release so the click after it is
    // swallowed: the switch to My order can drop the held tile from the entries, and a source that is
    // gone would otherwise end the gesture (and its click suppression) while the finger is still down.
    // It belongs to the entering press only: a press that begins in edit mode ends when its tile leaves
    // the entries. Plain on purpose: the entries effect reads it untracked, and the end of the session
    // resets it.
    let holdEnteredEdit = false
    // The tile a hold lifted while already in edit mode, for the release hook. Only a hold that began in
    // edit mode sets it, so the press that entered edit mode opens no menu. Reset when a session starts
    // (not when it ends: the session ends before the release hook runs); plain for the same reason.
    let holdMenuKey: string | null = null
    const NO_ITEMS: readonly LayoutItem[] = []
    const emptyLayout = computeLayout(NO_ITEMS, new Map())

    const geometryNow = (): GridGeometry | null => gridWindow?.getGeometry() ?? null

    // The state of one gesture, for the gate, the drop and the confirmation. Decision state, not display:
    // plain, a new object when a session starts (`onSession(true)`), and NEVER reset when it ends,
    // because the machine tears the session down (both end callbacks) before it calls `onDrop`.
    // `enabled` is fixed at the start: edit mode under My order, no search, no drop waiting for its
    // answer; a session that began outside edit mode (the press that enters it, a mouse drag) is never
    // enabled, even after edit mode starts mid-gesture. `pressedKey` and `pressedPicked` are the tile
    // the drag began on and the object it stood for; `travelled` latches once a touch has moved
    // `TOUCH_SLOP_PX` from `pressX`/`pressY` (a mouse drag, which began after 5 px, is past it).
    interface DragSession {
        enabled: boolean
        mouse: boolean
        travelled: boolean
        pressX: number
        pressY: number
        pressedKey: string | null
        pressedPicked: Picked | null
    }
    let drag: DragSession = { enabled: false, mouse: false, travelled: false, pressX: 0, pressY: 0, pressedKey: null, pressedPicked: null }
    // Where the latest pointerdown landed, written by a capture listener that runs before the machine's own
    // handler, because `onSession(true)` runs inside it and the record is rebuilt there.
    let pendingPress = { x: 0, y: 0 }
    // What the machine's last `resolveTarget` answered, with the slot behind it. `onDrop` matches its
    // target by identity and takes the slot from it; reset only when a session starts.
    let lastResolved: GridResolved | null = null
    // True while a drop waits for its confirmation: a second drop is ignored and no session is enabled.
    let dropInFlight = false
    let railRect = { left: 0, top: 0, width: 0, height: 0 }

    type MovePlan = Extract<DragPlan, { ok: true }>

    // The tiles the session would move now, from the live selection, entries and order. Null while the
    // gate fails: not enabled, not editing under My order, a search active, the pressed tile no longer the
    // object it was, or a tile without an order entry. `needTravel` false skips only the travel check (the
    // lift haptic), never any other.
    function livePlan(session: DragSession, needTravel: boolean): MovePlan | null {
        if (!session.enabled || !editing || sort !== 'order' || found.searching) {
            return null
        }
        if (needTravel && !session.mouse && !session.travelled) {
            return null
        }
        if (session.pressedKey === null || session.pressedPicked === null) {
            return null
        }
        const plan = dragPlan(picks, entries, entryByKey, DBState.db.characters, DBState.db.characterOrder, { key: session.pressedKey, picked: session.pressedPicked })
        return plan.ok ? plan : null
    }
    const movePlan = (session: DragSession): MovePlan | null => livePlan(session, true)

    // The content box starts after the scroller's border and left padding, the same two quantities the
    // window subtracts from the width it lays rows out in.
    function contentOriginX(): number {
        if (!gridScroller) {
            return 0
        }
        return (gridScroller.clientLeft || 0) + (parseFloat(getComputedStyle(gridScroller).paddingLeft) || 0)
    }

    // The drop model and the no-op answers are keyed by the identity of `entries`, which every change the
    // tiles read replaces; the order array itself is edited in place by `checkCharOrder` and the trash,
    // so its reference must never be a key.
    let modelFor: { entries: readonly GridEntry[], model: GridDropModel } | null = null
    function dropModel(): GridDropModel {
        if (modelFor === null || modelFor.entries !== entries) {
            modelFor = { entries, model: buildDropModel(entries) }
        }
        return modelFor.model
    }
    let noopMemo: { entries: readonly GridEntry[], moved: string, answers: Map<string, boolean> } | null = null
    function isNoopGap(plan: MovePlan, gap: Gap, key: string): boolean {
        const moved = JSON.stringify([...plan.keys])
        if (noopMemo === null || noopMemo.entries !== entries || noopMemo.moved !== moved) {
            noopMemo = { entries, moved, answers: new Map() }
        }
        let answer = noopMemo.answers.get(key)
        if (answer === undefined) {
            const order = DBState.db.characterOrder
            answer = order === undefined || moveManyToGap(order, plan.sources, gap) === order
            noopMemo.answers.set(key, answer)
        }
        return answer
    }

    const gridGeometry: RailGeometry = {
        sourceAt(_layout, x, y) {
            const geometry = geometryNow()
            const key = geometry ? tileKeyAt(geometry, x - contentOriginX(), y) : null
            const entry = key === null ? undefined : entryByKey.get(key)
            pressedKey = entry ? entry.key : null
            if (!entry) {
                return undefined
            }
            const kind = entry.kind === 'folder' ? 'folder' : entry.folderId !== undefined ? 'member' : 'char'
            return { key: entry.key, kind, ref: gestureRef(entry) }
        },
        hasKey: (_layout, key) => entryByKey.has(key),
        // Nothing here reads the `source` the machine hands over (it can be a placeholder for a tile with
        // no order entry); the moved set comes from the session and the live state.
        zoneCandidateAt(_layout, x, y) {
            const geometry = geometryNow()
            const plan = movePlan(drag)
            if (!geometry || !plan) {
                return null
            }
            return gridZoneCandidateAt(geometry, dropModel(), x - contentOriginX(), y, { keys: plan.keys, sources: plan.sources })
        },
        resolveTarget(input) {
            const geometry = geometryNow()
            const plan = movePlan(drag)
            if (!geometry || !plan) {
                lastResolved = { target: NO_TARGET, slot: null }
                return NO_TARGET
            }
            const resolved = resolveGridTarget({
                geometry,
                model: dropModel(),
                x: input.x - contentOriginX(),
                y: input.y,
                viewportY: input.y - host.getScrollTop(),
                viewportHeight: railRect.height,
                outside: input.outside,
                moved: { keys: plan.keys, sources: plan.sources },
                zoneKey: input.zoneKey,
                mergeArmed: input.mergeArmed,
                isNoop: (gap, key) => isNoopGap(plan, gap, key),
            })
            lastResolved = resolved
            return resolved.target
        },
    }

    //#region what the drag looks like

    // Display state, separate from the decision state above: cleared when the drag ends, whatever ended it.
    // The ghost is a body-level fixed element (the dragged tile's row may be unmounted by the window while
    // the finger scrolls); the bar and the ring are painted inside the tiles' own boxes, so the measured
    // row heights never change.
    const NO_KEYS: ReadonlySet<string> = new Set()
    const GHOST_SIZE = 56
    let ghost: HTMLElement | null = null
    let dimmedKeys: ReadonlySet<string> = $state.raw(NO_KEYS)
    let dropBar: { key: string, side: 'before' | 'after' } | null = $state.raw(null)
    let dropRing: string | null = $state.raw(null)

    function createGhost(plan: MovePlan) {
        removeGhost()
        const tile = drag.pressedKey === null || !gridScroller ? undefined
            : Array.from(gridScroller.querySelectorAll('[data-charlist-key]')).find((el) => el.getAttribute('data-charlist-key') === drag.pressedKey)
        const el = document.createElement('div')
        el.setAttribute('aria-hidden', 'true')
        el.setAttribute('data-grid-ghost', '')
        el.style.cssText = `position:fixed;left:0;top:0;width:${GHOST_SIZE}px;height:${GHOST_SIZE}px;pointer-events:none;z-index:1000;opacity:0.85;will-change:transform;transition:none`
        const copy = tile?.firstElementChild?.cloneNode(true)
        if (copy instanceof HTMLElement) {
            // The copy must never answer the tile lookups or take focus.
            copy.removeAttribute('data-charlist-key')
            copy.querySelectorAll('button').forEach((button) => button.setAttribute('tabindex', '-1'))
            el.appendChild(copy)
        } else {
            el.className = 'rounded-md bg-selected'
        }
        if (plan.count > 1) {
            const badge = document.createElement('span')
            badge.className = 'absolute -top-1 -right-1 min-w-5 h-5 px-1 flex items-center justify-center rounded-full bg-darkbutton border border-darkborderc text-textcolor text-xs'
            badge.textContent = String(plan.count)
            el.appendChild(badge)
        }
        document.body.appendChild(el)
        ghost = el
        dimmedKeys = plan.keys
    }

    function removeGhost() {
        ghost?.remove()
        ghost = null
        dimmedKeys = NO_KEYS
        dropBar = null
        dropRing = null
    }

    // The ghost and the dimming appear with the first evaluation that can target, and go if the gate fails.
    function followPointer(x: number, y: number) {
        const plan = movePlan(drag)
        if (!plan) {
            if (ghost) {
                removeGhost()
            }
            return
        }
        if (!ghost) {
            createGhost(plan)
        }
        ghost!.style.transform = `translate3d(${x - GHOST_SIZE / 2}px, ${y - GHOST_SIZE / 2}px, 0)`
    }

    // The bar sits on the edge of the tile the slot is beside; the end of the list is the last tile's right edge.
    function barFor(slot: GridSlot): { key: string, side: 'before' | 'after' } | null {
        if (slot.kind === 'gap') {
            return { key: slot.anchorKey, side: slot.side }
        }
        if (slot.kind === 'end' && entries.length > 0) {
            return { key: entries[entries.length - 1].key, side: 'after' }
        }
        return null
    }

    //#endregion

    //#region the drop

    type Order = typeof DBState.db.characterOrder

    // What a release would do, built from the live state: every input is read again here, so the same
    // function builds the plan before a confirmation and again after it.
    interface DropPlan {
        plan: MovePlan
        merge: boolean
        // What the slot was: a drop onto a character (`merge`), onto a folder tile (`append`), or a gap, which
        // includes the `end` slot and a gap inside an open folder.
        kind: 'merge' | 'append' | 'gap'
        dissolved: DissolvedFolder[]
        // The tile the slot is on or beside and the object it stands for; the folder object a folder gap is in.
        anchorKey: string | null
        anchorPicked: Picked | null
        destFolder: DissolvedFolder['entry'] | null
        apply: (order: Order) => Order
    }

    function planDrop(session: DragSession, slot: GridSlot): DropPlan | null {
        const plan = movePlan(session)
        const order = DBState.db.characterOrder
        if (!plan || order === undefined) {
            return null
        }
        if (slot.kind === 'merge') {
            const tile = entryByKey.get(slot.tileKey)
            const target = tile?.ref
            if (!tile || tile.kind !== 'char' || target?.kind !== 'char' || plan.keys.has(tile.key)) {
                return null
            }
            const spec = { id: v4(), name: language.sidebarUi.defaultFolderName }
            return {
                plan,
                merge: true,
                kind: 'merge',
                dissolved: foldersDissolvedBy(order, plan.sources, { in: 'merge', target }),
                anchorKey: tile.key,
                anchorPicked: resolvePicked(tile, DBState.db.characters, order),
                destFolder: null,
                apply: (live) => groupIntoFolder(live, plan.sources, spec, target),
            }
        }
        let gap: Gap | null
        let anchorKey: string | null = null
        if (slot.kind === 'append') {
            const tile = entryByKey.get(slot.tileKey)
            const ref = tile?.ref
            if (!tile || tile.kind !== 'folder' || ref?.kind !== 'folder' || plan.keys.has(tile.key)) {
                return null
            }
            gap = appendGap(order, ref)
            anchorKey = tile.key
        } else {
            gap = gapOf(slot, dropModel())
            anchorKey = slot.kind === 'gap' ? slot.anchorKey : null
        }
        if (!gap) {
            return null
        }
        const destFolder = gap.in === 'folder' ? folderEntryAt(order, gap.folder) : null
        if (gap.in === 'folder' && !destFolder) {
            return null
        }
        const anchor = anchorKey === null ? undefined : entryByKey.get(anchorKey)
        const toGap = gap
        return {
            plan,
            merge: false,
            kind: slot.kind === 'append' ? 'append' : 'gap',
            dissolved: foldersDissolvedBy(order, plan.sources, toGap),
            anchorKey,
            anchorPicked: anchor ? resolvePicked(anchor, DBState.db.characters, order) : null,
            destFolder,
            apply: (live) => moveManyToGap(live, plan.sources, toGap),
        }
    }

    // The same destination as the plan the user was asked about: the same anchor and folder objects and the
    // same set of dissolved folders, by identity.
    function sameDrop(asked: DropPlan, now: DropPlan): boolean {
        const sameAnchor = asked.anchorPicked === null ? now.anchorPicked === null : now.anchorPicked !== null && samePick(asked.anchorPicked, now.anchorPicked)
        return asked.merge === now.merge
            && asked.anchorKey === now.anchorKey
            && sameAnchor
            && asked.destFolder === now.destFolder
            && asked.dissolved.length === now.dissolved.length
            && asked.dissolved.every((folder) => now.dissolved.some((other) => other.entry === folder.entry))
    }

    function folderIdCount(order: readonly OrderEntry[] | undefined, id: string): number {
        return (order ?? []).filter((entry) => typeof entry === 'object' && entry !== null && Array.isArray(entry.data) && entry.id === id).length
    }

    // A kept folder tile is picked again only for an id that is unique before and after a write: a folder
    // an operation edits is a new object and would otherwise leave the selection, but with a repeated id a
    // move can shift occurrences, so the folder now at that key may be a look-alike the user never picked.
    interface KeptFolder { key: string, ref: FolderRef, unique: boolean }

    // The picked folder tiles a write keeps (not the dissolved ones), noted before the write with whether
    // their id is unique in the order.
    function keptPickedFolders(dissolved: readonly DissolvedFolder[]): KeptFolder[] {
        const kept: KeptFolder[] = []
        for (const [key, pick] of picks) {
            const ref = entryByKey.get(key)?.ref
            if (pick.kind === 'folder' && ref?.kind === 'folder' && !dissolved.some((folder) => folder.entry === pick.folder)) {
                kept.push({ key, ref, unique: folderIdCount(DBState.db.characterOrder, ref.id) === 1 })
            }
        }
        return kept
    }

    // After the write, synchronously: a kept folder is picked again only when its id is unique before and
    // after, because a folder the operation edited is a new object and the stale-pick effect would drop it.
    function repickKeptFolders(kept: readonly KeptFolder[]) {
        for (const folder of kept) {
            if (folder.unique && folderIdCount(DBState.db.characterOrder, folder.ref.id) === 1) {
                const now = folderEntryAt(DBState.db.characterOrder ?? [], folder.ref)
                if (now) {
                    picks.set(folder.key, { kind: 'folder', folder: now })
                }
            }
        }
    }

    // The one write of a drag: the rail's assignment and repair of the saved order, then the follow-ups.
    // A merge clears the selection; a move or an append keeps it (kept folder tiles are picked again).
    function commitDrop(drop: DropPlan): boolean {
        const keptFolders = drop.merge ? [] : keptPickedFolders(drop.dissolved)
        const idsBefore = folderIdsInOrder()
        const orderBefore = copyOrder(DBState.db.characterOrder)
        if (!applyGridOrderChange(drop.apply)) {
            return false
        }
        const orderAfter = copyOrder(DBState.db.characterOrder)
        const idsAfter = folderIdsInOrder()
        for (const id of idsBefore) {
            const at = openFolders.indexOf(id)
            if (!idsAfter.has(id) && at !== -1) {
                openFolders.splice(at, 1)
            }
        }
        if (drop.merge) {
            picks.clear()
        }
        repickKeptFolders(keptFolders)
        const undoKind = dropUndoKind(drop, orderBefore, orderAfter)
        if (undoKind !== null) {
            postOrderUndo(undoKind, orderBefore, orderAfter, drop.plan.count)
        }
        void announce(language.othersUi.editMoved(drop.plan.count))
        return true
    }

    // Which drops offer an Undo: a new folder (merge), a write that removed a folder (a dragged folder dissolved
    // or a source folder emptied; counted by occurrences, so a lost same-id twin counts), and a drop onto a folder
    // tile. A plain gap move, inside an open folder too, offers none.
    function dropUndoKind(drop: DropPlan, before: OrderCopy, after: OrderCopy): OrderUndoKind | null {
        if (drop.kind === 'merge') {
            return 'merged'
        }
        if (foldersLost(before, after)) {
            return 'folderRemoved'
        }
        return drop.kind === 'append' ? 'movedIntoFolder' : null
    }

    // Asks first when the drop would remove a dragged folder, then builds the plan again from the live
    // state, because the order, the selection or the screen may have changed while the question was open.
    // It handles its own errors: the machine's guard around `onDrop` does not see a rejected promise.
    async function confirmAndDrop(asked: DropPlan, session: DragSession, slot: GridSlot, generation: number) {
        try {
            const names = asked.dissolved.map((dissolved) => dissolved.entry.name || language.sidebarUi.defaultFolderName)
            if (!await alertConfirm(language.othersUi.editFolderRemoveConfirm(names))) {
                return
            }
            if (generation !== dropGeneration) {
                return
            }
            const now = planDrop(session, slot)
            if (now && sameDrop(asked, now)) {
                commitDrop(now)
            }
        } catch (error) {
            console.error('Grid drop failed:', error)
        } finally {
            dropInFlight = false
        }
    }

    // Runs synchronously inside the machine's `pointerUp`, after the session ended. The `source` the
    // machine passes is never used: it can be a placeholder; the tiles come from the session record and
    // the destination from the slot of the target the resolver recorded.
    function handleDrop(target: Target) {
        const resolved = lastResolved
        if (dropInFlight || resolved === null || resolved.target !== target || resolved.slot === null) {
            return
        }
        const session = drag
        const asked = planDrop(session, resolved.slot)
        if (!asked) {
            return
        }
        if (asked.dissolved.length === 0) {
            commitDrop(asked)
            return
        }
        dropInFlight = true
        void confirmAndDrop(asked, session, resolved.slot, dropGeneration)
    }

    //#endregion

    //#region the keyboard

    // Alt+Left and Alt+Right on a focused tile in edit mode move that one tile one place: the rail's
    // `keyboardMove` over the Grid's tiles (`gridKeyboard`), written by the same `applyGridOrderChange` as a
    // drop. The selection is neither moved nor cleared (kept folder tiles are picked again), and a result
    // that changes nothing writes nothing.
    function announcePosition(info: PositionInfo | null) {
        if (info) {
            void announce(info.folderName === undefined
                ? language.sidebarUi.movePosition(info.position, info.total)
                : language.sidebarUi.movePositionInFolder(info.position, info.total, info.folderName || language.sidebarUi.defaultFolderName))
        }
    }

    // Focus goes back to the moved tile once the rows are rebuilt (its element is new when it changed rows),
    // after scrolling its row into view if the move took it out of sight.
    async function focusTile(ref: ItemRef) {
        await afterFlush()
        const geometry = geometryNow()
        const key = tileKeyOfRef(entries, ref)
        const scroller = gridScroller
        if (!editing || key === null || !scroller || !geometry) {
            return
        }
        const index = rowIndexOf(key)
        if (index >= 0) {
            centreRowIfHidden(geometry, index, scroller)
            await afterFlush()
        }
        const tile = Array.from(scroller.querySelectorAll('[data-charlist-key]')).find((el) => el.getAttribute('data-charlist-key') === key)
        tile?.querySelector('button')?.focus({ preventScroll: true })
    }

    async function moveFocusedTile(tileKey: string, dir: MoveDirection) {
        const order = DBState.db.characterOrder
        if (order === undefined) {
            return
        }
        const live = new Set(found.live.map((match) => match.chaId))
        const result = gridKeyMove(entries, order, tileKey, dir, (id) => live.has(id))
        if (result.kind === 'edge') {
            void announce(result.dir === 'up' ? language.sidebarUi.moveAtStart : language.sidebarUi.moveAtEnd)
        }
        else if (result.kind === 'refuse-sole') {
            void announce(language.sidebarUi.moveWouldRemoveFolder(result.folderName || language.sidebarUi.defaultFolderName))
        }
        else if (result.kind === 'focus') {
            announcePosition(result.info)
            await focusTile(result.ref)
        }
        else if (result.kind === 'move') {
            const kept = keptPickedFolders([])
            if (applyGridOrderChange(() => result.order)) {
                repickKeptFolders(kept)
                announcePosition(result.info)
                await focusTile(result.ref)
            }
        }
    }

    // The browser would take Alt+Left for history Back, so every handled press is kept from it first,
    // including a refused or blocked one; then a gesture in progress, a drop waiting for its answer and a
    // repeating key only keep the press from acting.
    function onTileKeyDown(event: KeyboardEvent) {
        if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || !event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) {
            return
        }
        if (event.isComposing || !editing || sort !== 'order' || found.searching) {
            return
        }
        const target = event.target
        const tileKey = target instanceof Element ? target.closest('[data-charlist-key]')?.getAttribute('data-charlist-key') ?? null : null
        const dir = directionOfKey(event.key)
        if (tileKey === null || dir === null) {
            return
        }
        event.preventDefault()
        event.stopPropagation()
        if (keyEventBlocked(event) || machine.isPressed || dropInFlight || event.repeat) {
            return
        }
        void moveFocusedTile(tileKey, dir)
    }

    // The plain arrow keys, Home, End, PageUp and PageDown on a tile (or a control inside it) move focus to another
    // tile, in every sort, in a search and in edit mode alike; the grid is one Tab stop (`CharacterWindow`). A handled
    // key is kept from the browser, which would scroll, and from the app's hotkeys, at an end of the grid too. While
    // an alert covers the page, a gesture is in progress or a drop waits for its answer, focus stays where it is.
    function onFocusKeyDown(event: KeyboardEvent) {
        if (event.altKey || event.ctrlKey || event.shiftKey || event.metaKey || event.isComposing) {
            return
        }
        const target = event.target
        const holder = target instanceof Element ? target.closest('[data-charlist-key]') : null
        const from = holder?.getAttribute('data-charlist-key') ?? null
        const geometry = geometryNow()
        if (from === null || !geometry || !gridScroller || keyEventBlocked(event) || machine.isPressed || dropInFlight) {
            return
        }
        const rowHeight = geometry.layout.heights[rowIndexOf(from)]
        const pageRows = rowHeight > 0 ? Math.max(1, Math.floor(gridScroller.clientHeight / rowHeight)) : 1
        const to = gridFocusTarget(geometry.rows, from, event.key, pageRows)
        if (to === null) {
            return
        }
        event.preventDefault()
        event.stopPropagation()
        if (to !== from) {
            gridWindow?.focusCard(to)
        }
    }

    //#endregion

    // The long press that enters edit mode and the lift of a tile in edit mode give the same short tick.
    function vibrateTick() {
        try {
            navigator.vibrate?.(15)
        } catch {
            // Vibration is a courtesy; a refusal changes nothing.
        }
    }

    // The menu of the tile a hold lifted, released in place: one body for a folder tile (`onTouchMenu`) and a
    // character tile (`onTouchHold`). The key is read once and cleared, so a release opens it only once.
    function openHeldTileMenu() {
        const key = holdMenuKey
        holdMenuKey = null
        if (key !== null) {
            openTileMenu(key)
        }
    }

    const host: RailHost = {
        getLayout: () => geometryNow()?.layout ?? emptyLayout,
        readRect: () => {
            const rect = gridScroller?.getBoundingClientRect()
            railRect = rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : { left: 0, top: 0, width: 0, height: 0 }
            return railRect
        },
        getScrollTop: () => gridScroller?.scrollTop ?? 0,
        getScrollMax: () => gridScroller ? Math.max(0, gridScroller.scrollHeight - gridScroller.clientHeight) : 0,
        setScrollTop: (top) => {
            if (gridScroller) {
                gridScroller.scrollTop = Math.max(0, Math.min(top, host.getScrollMax()))
            }
        },
        captureTake: (pointerId) => {
            try {
                gridScroller?.setPointerCapture?.(pointerId)
            } catch {
                // The pointer is not active; the gesture then ends through its pointer events.
            }
        },
        captureRelease: (pointerId) => {
            try {
                gridScroller?.releasePointerCapture?.(pointerId)
            } catch {
                // Already released.
            }
        },
        // A held finger scrolls the Grid only while the drag can reach a target: not for the press that
        // enters edit mode, not for a hold that has not travelled, not under a search.
        edgeScroll: () => movePlan(drag) !== null,
        onSession: (active) => {
            if (active) {
                holdMenuKey = null
                drag = {
                    enabled: editing && sort === 'order' && !found.searching && !dropInFlight,
                    mouse: false,
                    travelled: false,
                    pressX: pendingPress.x,
                    pressY: pendingPress.y,
                    pressedKey: null,
                    pressedPicked: null,
                }
                lastResolved = null
            }
            else {
                lifted = false
                holdEnteredEdit = false
            }
            binding?.setSession(active)
        },
        // A touch hold that reached the lift time. A mouse never gets here: its drag start reports no lift.
        onLift: () => {
            lifted = true
        },
        onDragStart: () => {
            const entry = pressedKey === null ? undefined : entryByKey.get(pressedKey)
            if (!entry) {
                return
            }
            if (drag.enabled) {
                const picked = resolvePicked(entry, DBState.db.characters, DBState.db.characterOrder)
                if (picked) {
                    drag.pressedKey = entry.key
                    drag.pressedPicked = picked
                }
                else {
                    drag.enabled = false
                }
            }
            if (!lifted) {
                // A mouse drag in edit mode has no hold menu and no haptic; it is past the travel gate.
                if (drag.enabled) {
                    drag.mouse = true
                }
                return
            }
            if (editing) {
                holdMenuKey = entry.key
                // The tick says the tile is lifted; a hold that cannot drag stays silent.
                if (livePlan(drag, false)) {
                    vibrateTick()
                }
                return
            }
            vibrateTick()
            holdEnteredEdit = true
            enterEdit(entry)
        },
        onGhost: (x, y) => {
            if (!drag.travelled && Math.hypot(x - drag.pressX, y - drag.pressY) >= TOUCH_SLOP_PX) {
                drag.travelled = true
            }
            followPointer(x, y)
        },
        onTarget: (target) => {
            const slot = lastResolved?.target === target ? lastResolved.slot : null
            if (!slot || target.kind === 'none' || (target.kind === 'gap' && target.noop)) {
                dropBar = null
                dropRing = null
            }
            else if (target.kind === 'gap') {
                dropRing = null
                dropBar = barFor(slot)
            }
            else {
                dropBar = null
                dropRing = target.key
            }
        },
        onDragEnd: () => removeGhost(),
        onDrop: (_source, target) => handleDrop(target),
        onSpringOpen: () => {},
        // A hold released in place on a folder tile or on a character tile, begun in edit mode: the tile's menu.
        onTouchMenu: openHeldTileMenu,
        onTouchHold: openHeldTileMenu,
    }

    const machine = new RailDrag(host, undefined, gridGeometry, { touchMergeDwellMs: GRID_TOUCH_MERGE_DWELL_MS })

    // A press whose tile left the entries ends without effect, except a hold that already entered edit
    // mode (see holdEnteredEdit).
    $effect(() => {
        // A session starts only on the Grid tab, so elsewhere the entries are not read unless one lingers.
        if (selected === 0 || machine.isPressed) {
            void entries
        }
        untrack(() => {
            if (!holdEnteredEdit) {
                machine.layoutChanged()
            }
        })
    })

    function attachGrid(node: HTMLDivElement) {
        gridScroller = node
        // Capture phase and registered first, so it runs before the machine's own pointerdown handler,
        // which starts the session and needs the press point (a second finger is ignored).
        const onPressCapture = (event: PointerEvent) => {
            if (!machine.isPressed) {
                pendingPress = { x: event.clientX, y: event.clientY }
            }
        }
        node.addEventListener('pointerdown', onPressCapture, true)
        binding = bindRail(node, machine)
        // Bubble phase, after bindRail's capture-phase guard: a touch-originated contextmenu is stopped
        // there and never reaches this. Right-click and the context-menu key open the same menu as a hold,
        // in edit mode only; otherwise the browser's own menu stays.
        const onContextMenu = (event: MouseEvent) => {
            const target = event.target
            if (!editing || sort !== 'order' || !(target instanceof Element)) {
                return
            }
            const key = target.closest('[data-charlist-key]')?.getAttribute('data-charlist-key') ?? null
            const entry = key === null ? undefined : entryByKey.get(key)
            if (key === null || (entry?.kind !== 'char' && entry?.kind !== 'folder')) {
                return
            }
            event.preventDefault()
            if (!keysBlockedNow()) {
                openTileMenu(key)
            }
        }
        node.addEventListener('contextmenu', onContextMenu)
        node.addEventListener('keydown', onTileKeyDown)
        node.addEventListener('keydown', onFocusKeyDown)
        return () => {
            node.removeEventListener('keydown', onFocusKeyDown)
            node.removeEventListener('keydown', onTileKeyDown)
            node.removeEventListener('contextmenu', onContextMenu)
            node.removeEventListener('pointerdown', onPressCapture, true)
            machine.cancel()
            binding?.destroy()
            binding = null
            gridScroller = null
        }
    }

    onDestroy(() => {
        // A confirmation still open must not write after the screen is gone.
        dropGeneration++
        dropPendingPick()
        machine.destroy()
        ghost?.remove()
        ghost = null
    })

    //#endregion

    // A toggle re-chunks the rows, and an open folder's tile moves into the row of its section, so the
    // element that holds focus is re-created. The focused tile is named before the change; if focus was
    // lost by the change, it goes back to that tile.
    async function toggleFolder(id: string) {
        const held = document.activeElement?.closest('[data-charlist-key]') ?? null
        const heldKey = held?.getAttribute('data-charlist-key') ?? null
        const list = held?.closest('[role="list"]') ?? null
        const at = openFolders.indexOf(id)
        if (at === -1) {
            openFolders.push(id)
        } else {
            openFolders.splice(at, 1)
        }
        if (heldKey === null || list === null) {
            return
        }
        await afterFlush()
        const active = document.activeElement
        if (active && active !== document.body && active.isConnected) {
            return
        }
        const card = Array.from(list.querySelectorAll('[data-charlist-key]')).find((el) => el.getAttribute('data-charlist-key') === heldKey)
        card?.querySelector('button')?.focus({ preventScroll: true })
    }

    function toggleExpanded(id: string) {
        if (expanded.has(id)) {
            expanded.delete(id)
        } else {
            expanded.add(id)
        }
    }

    function reportClamp(id: string, clamped: boolean) {
        // An expanded block is not clamped, so its measurement says nothing.
        if (expanded.has(id)) {
            return
        }
        if (clamped) {
            overflowing.add(id)
        } else {
            overflowing.delete(id)
        }
    }
</script>

{#snippet listCard(cardKey: string, position: number, visible: () => boolean)}
    {@const index = indexByKey.get(cardKey) ?? -1}
    {@const char = DBState.db.characters[index]}
    <!-- Defence in depth: a position past the end of a shrinking list draws no row instead of throwing. -->
    {#if char}
        {@const parsedDesc = parseMultilangString(char.creatorNotes ?? '')}
        <!-- The whole row opens the character. Keyboard users reach it through the name button, whose click bubbles here; the row's other buttons stop their clicks, and a click on a link inside the description is left to the link. -->
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div class="flex p-2 border border-darkborderc rounded-md cursor-pointer transition-colors duration-150 hover:bg-darkbutton/40" data-part="library-row" onclick={(event) => {
            if (clickedLink(event) || (!clickedButton(event) && selectedInside(event.currentTarget, window.getSelection()))) { return }
            pick(index)
        }}>
            <CharListAvatar src={char.image} thumb={libraryThumbOf(metaIndex, char.chaId)} {visible} busy={openingIndex === index} />
            <div class="flex-1 flex flex-col ml-2 min-w-0">
                <h4 class="text-textcolor font-bold text-lg mb-1 break-words"><button class="text-start font-bold cursor-pointer rounded-sm focus-visible:outline-hidden risu-focus-ring" aria-busy={openingIndex === index ? 'true' : undefined}><CharacterNameRow chaId={char.chaId} name={char.name || language.settingsPage.unnamed} /></button><CharacterReplyStop chaId={char.chaId} name={char.name || language.settingsPage.unnamed} class="ms-1 inline-flex align-middle" /></h4>
                <CharacterDescription
                    text={parsedDesc['en'] || parsedDesc['xx'] || language.othersUi.noDescription}
                    visible={true}
                    clamped={!expanded.has(char.chaId)}
                    onClampChange={(clamped) => reportClamp(char.chaId, clamped)}
                />
                <div class="flex gap-2 items-center">
                    {#if expanded.has(char.chaId) || overflowing.has(char.chaId)}
                        <button class="text-sm hover:text-textcolor text-textcolor2" aria-expanded={expanded.has(char.chaId)} onclick={(event) => {
                            event.stopPropagation()
                            toggleExpanded(char.chaId)
                        }}>
                            {expanded.has(char.chaId) ? language.othersUi.showLess : language.othersUi.showMore}
                        </button>
                    {/if}
                    <div class="grow"></div>
                    {#if studio?.available(index)}
                        <button
                            class="hover:text-textcolor text-textcolor2"
                            data-part="library-studio"
                            data-cha-id={char.chaId}
                            aria-label={language.studioOpenInNamed(char.name || language.settingsPage.unnamed)}
                            title={language.studioOpenInNamed(char.name || language.settingsPage.unnamed)}
                            onclick={(event) => {
                                event.stopPropagation()
                                studio?.open(index, event.currentTarget)
                            }}
                        >
                            <LayoutPanelLeftIcon />
                        </button>
                    {/if}
                    <button class="hover:text-textcolor text-textcolor2" data-part="library-trash" aria-label={language.othersUi.editMoveToTrash} title={language.othersUi.editMoveToTrash} onclick={(event) => {
                        event.stopPropagation()
                        removeChar(char, char.name, 'normal', { onTrashed: postTrashUndo })
                    }}>
                        <TrashIcon aria-hidden="true" />
                    </button>
                </div>
            </div>
        </div>
    {/if}
{/snippet}

<!-- What a folder tile always shows, over its picture when it has one: its name when the setting asks for it, else the icon. -->
{#snippet folderFace(name: string, open: boolean)}
    {#if DBState.db.showFolderName}
        <span class="relative truncate font-bold text-sm px-1 {FACE_SHADOW}">{name}</span>
    {:else if open}
        <FolderOpenIcon class="relative {FACE_SHADOW}" />
    {:else}
        <FolderIcon class="relative {FACE_SHADOW}" />
    {/if}
{/snippet}

<!-- Painted over the tile's own box, so a selected tile adds nothing to the measured row height. -->
{#snippet pickMark(picked: boolean)}
    {#if picked}
        <span class="absolute inset-0 rounded-md border-2 border-textcolor bg-selected/40 pointer-events-none flex items-start justify-start p-0.5" aria-hidden="true" data-charlist-picked>
            <CheckIcon size={16} class="text-textcolor drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]" />
        </span>
    {/if}
{/snippet}

<!-- The target of a drag, painted over the tile's own box like pickMark: a bar on the edge a dropped tile would land beside, or a ring on the tile a drop would merge into or append to. -->
{#snippet dropMark(key: string)}
    {#if dropRing === key}
        <span class="absolute inset-0 rounded-md ring-2 ring-textcolor2 bg-textcolor/10 pointer-events-none" aria-hidden="true" data-grid-drop-ring></span>
    {:else if dropBar?.key === key}
        <span class="absolute inset-y-0 w-[3px] rounded-full bg-textcolor pointer-events-none {dropBar.side === 'before' ? 'left-0' : 'right-0'}" aria-hidden="true" data-grid-drop-bar></span>
    {/if}
{/snippet}

<!-- The Home tile's name beneath its picture: at most two lines, so a measured row is 100 or 116 px. The picture's button already carries the name for assistive technology. No chat count: an archived stub holds a placeholder chat. -->
{#snippet tileName(name: string)}
    <span class="mt-1 w-full text-center text-xs leading-4 text-textcolor2 line-clamp-2 break-words pointer-events-none" data-charlist-tile-name aria-hidden="true">{name}</span>
{/snippet}

<!-- Every control of a tile takes the tile's tabindex, so one Tab stop holds for the whole grid: Tab goes through the controls of the current tile and then leaves the grid. -->
{#snippet gridCard(cardKey: string, position: number, visible: () => boolean, tabStop: boolean)}
    {@const entry = entryByKey.get(cardKey)}
    {@const tabindex = tabStop ? undefined : -1}
    {#if entry?.kind === 'folder'}
        <!-- The tile is a native button; its picture is decorative and the folder's name is the button's. In edit mode a tap selects it and the corner chevron opens or closes the folder. -->
        <div class="relative flex text-textcolor {homeVariant ? 'flex-col items-center w-[4.5rem]' : 'items-center'}" class:opacity-40={dimmedKeys.has(entry.key)}>
            <button
                class="relative overflow-hidden shrink-0 flex justify-center items-center rounded-md {homeVariant ? 'h-[4.5rem] w-[4.5rem] min-h-[4.5rem]' : 'h-14 w-14 min-h-14'} shadow-lg border border-selected cursor-pointer hover:border-textcolor2 transition-colors duration-150 {folderTileClass(entry.color)}"
                {tabindex}
                aria-expanded={entry.open}
                aria-pressed={editing ? picks.has(entry.key) : undefined}
                aria-label={entry.name || language.sidebarUi.defaultFolderName}
                onclick={() => {
                    if (editing) {
                        togglePick(entry)
                    } else {
                        void toggleFolder(entry.id)
                    }
                }}
            >
                {#if entry.imgFile}
                    <!-- The picture is a layer beneath the face; a picture that is missing, fails to load or is hidden leaves the face alone, as in the rail. -->
                    {#await folderPicture(entry.key, entry.imgFile)}
                        <span class="absolute inset-0" aria-hidden="true"></span>
                    {:then pictureStyle}
                        {#if pictureStyle && !pictureStyle.includes('url("")')}
                            <span class="absolute inset-0" aria-hidden="true" style={pictureStyle}></span>
                        {/if}
                    {:catch}
                        <span class="absolute inset-0" aria-hidden="true"></span>
                    {/await}
                {/if}
                {@render folderFace(entry.name, entry.open)}
            </button>
            {#if homeVariant}
                {@render tileName(entry.name || language.sidebarUi.defaultFolderName)}
            {/if}
            {#if editing}
                {@render pickMark(picks.has(entry.key))}
                <button
                    class="absolute top-0 right-0 z-10 flex items-center justify-center h-7 w-7 rounded-md bg-darkbutton/90 border border-darkborderc text-textcolor hover:bg-selected cursor-pointer"
                    {tabindex}
                    aria-expanded={entry.open}
                    aria-label={language.othersUi.editFolderToggle}
                    onclick={() => { void toggleFolder(entry.id) }}
                >
                    {#if entry.open}
                        <ChevronDownIcon size={14} />
                    {:else}
                        <ChevronRightIcon size={14} />
                    {/if}
                </button>
            {/if}
            {@render dropMark(entry.key)}
        </div>
    {:else if entry}
        {@const index = entry.index}
        {@const char = DBState.db.characters[index]}
        {@const replyState = replyStateOf(char)}
        <!-- A search result, or any sort but My order, names the folder of each member. -->
        {@const badge = (found.searching || sort !== 'order') && entry.folderName !== undefined ? (entry.folderName || language.sidebarUi.defaultFolderName) : undefined}
        <!-- Defence in depth: a position past the end of a shrinking list draws no tile instead of throwing. -->
        {#if char}
            <!-- The avatar's button is not a prop of CharListAvatar: in edit mode the attachment gives it aria-pressed from the selection. -->
            <div
                class="flex text-textcolor {homeVariant ? 'flex-col items-center w-[4.5rem]' : 'items-center'}"
                data-part="library-tile"
                class:relative={badge !== undefined || editing || replyState.writing || replyState.mark !== null}
                class:opacity-40={dimmedKeys.has(entry.key)}
                {@attach (node: HTMLElement) => {
                    const button = node.querySelector('button')
                    if (!button) {
                        return
                    }
                    if (editing) {
                        button.setAttribute('aria-pressed', String(picks.has(entry.key)))
                    } else {
                        button.removeAttribute('aria-pressed')
                    }
                }}
            >
                <CharListAvatar
                    src={char.image}
                    thumb={libraryThumbOf(metaIndex, char.chaId)}
                    {visible}
                    large={homeVariant}
                    fallbackStyle={char.image ? '' : index === $selectedCharID ? 'background:var(--color-selected)' : ''}
                    label={char.name || language.settingsPage.unnamed}
                    busy={openingIndex === index}
                    {tabindex}
                    onclick={() => {
                        if (editing) {
                            togglePick(entry)
                        } else {
                            pick(index)
                        }
                    }}
                >
                    {#if !char.image}
                        {#if char.type === 'group'}
                            <Users />
                        {:else}
                            <User/>
                        {/if}
                    {/if}
                </CharListAvatar>
                {#if homeVariant}
                    {@render tileName(char.name || language.settingsPage.unnamed)}
                {/if}
                {#if editing}
                    {@render pickMark(picks.has(entry.key))}
                {/if}
                {@render dropMark(entry.key)}
                {#if replyState.writing}
                    <ReplyStopButton {tabindex} label={language.chatStopReplyFor(char.name || language.settingsPage.unnamed)} onstop={() => stopRepliesOf(char.chaId)} class="absolute top-0 start-0 bg-darkbg/80" />
                {/if}
                {#if replyState.mark === 'reply'}
                    <span data-part="reply-new-dot" role="img" aria-label={language.chatNewReplyDot} class="absolute top-0 end-0 size-3 rounded-full bg-selected border border-textcolor2 pointer-events-none"></span>
                {:else if replyState.mark === 'error'}
                    <span data-part="reply-error-dot" role="img" aria-label={language.chatReplyErrorDot} class="absolute top-0 end-0 size-3 rounded-full bg-draculared pointer-events-none"></span>
                {/if}
                {#if badge !== undefined}
                    <span class="absolute inset-x-0 flex items-center gap-0.5 px-0.5 rounded-b-md {homeVariant ? 'top-[4.5rem] -translate-y-full' : 'bottom-0'} bg-darkbg/80 text-textcolor2 text-[10px] leading-tight pointer-events-none">
                        <FolderIcon size={10} class="shrink-0" />
                        <span class="truncate">{badge}</span>
                    </span>
                {/if}
            </div>
        {/if}
    {/if}
{/snippet}

<!-- The empty library's hero (Create and Import select a character and then close this screen) or the
     no-match line. Shown in place of the Simple, Grid and List content. -->
{#snippet libraryEmptyState()}
    {#if libraryEmpty && homeVariant}
        <div class="flex-1 min-h-0 overflow-y-auto"><p class="text-textcolor2 text-sm text-center mt-4" data-part="library-all-trashed">{language.homeLibraryAllTrashed}</p></div>
    {:else if libraryEmpty}
        <div class="flex-1 min-h-0 overflow-y-auto flex justify-center">
            <HomeEmptyHero onselected={() => endGrid()} />
        </div>
    {:else}
        <div class="flex-1 min-h-0 overflow-y-auto"><p class="text-textcolor2 text-sm text-center mt-4" data-part="library-no-match">{language.libraryNoMatch}</p></div>
    {/if}
{/snippet}

<div class={homeVariant ? 'flex min-h-0 w-full flex-1' : 'h-full w-full flex justify-center'}>
    <div class={homeVariant ? 'home-library flex min-h-0 w-full flex-1 flex-col' : 'h-full p-6 bg-darkbg max-w-full w-2xl flex flex-col'}>
        <div class="mx-4 mb-6 flex flex-col shrink-0" data-part="library-head">
            <div class="flex items-center gap-3 mb-2">
                {#if !homeVariant}
                    <button
                        class="flex items-center justify-center p-2 rounded-lg hover:bg-selected transition-colors shrink-0"
                        data-part="library-back"
                        onclick={() => endGrid()}
                        aria-label={language.settingsPage.back}
                        title={language.settingsPage.back}
                    >
                        <ArrowLeft size={20} />
                    </button>
                {/if}
                <div class="flex-1">
                    <TextInput label={language.search} placeholder={language.search} bind:value={search} size="lg" autocomplete="off" fullwidth={true}/>
                </div>
            </div>
            <div class="flex flex-wrap gap-2 mt-2">
                <!-- Renders no box of its own, so the buttons wrap and size exactly as direct children of the row. -->
                <div data-part="library-views" class="contents">
                    <Button styled={selected === 3 ? 'primary' : 'outlined'} size="sm" ariaPressed={selected === 3} onclick={() => selectTab(3)}>
                        {language.simple}
                    </Button>
                    <Button styled={selected === 0 ? 'primary' : 'outlined'} size="sm" ariaPressed={selected === 0} onclick={() => selectTab(0)}>
                        {language.grid}
                    </Button>
                    <Button styled={selected === 1  ? 'primary' : 'outlined'} size="sm" ariaPressed={selected === 1} onclick={() => selectTab(1)}>
                        {language.list}
                    </Button>
                </div>
                <!-- The Trash is a place, not a way of viewing the library, so it stands beside the view segment with its own count. -->
                <div class="library-trash-entry flex items-center gap-1">
                    <Button styled={selected === 2  ? 'primary' : 'outlined'} size="sm" ariaPressed={selected === 2} onclick={() => selectTab(2)}>
                        {language.trash}
                    </Button>
                    <span class="text-textcolor2 text-sm">{found.trash.length}</span>
                </div>
                <div class="grow"></div>
                {#if selected === 0 && editing}
                    <Button styled="outlined" size="sm" className="shrink-0 whitespace-nowrap" onclick={() => { void checkOrderNow() }}>
                        {language.othersUi.orderCheckButton}
                    </Button>
                {/if}
                <span class="text-textcolor2 text-sm">
                    {language.libraryCharacterCount(selected === 2 ? found.trash.length : found.live.length)}
                </span>
            </div>
            {#if selected === 0}
                <!-- Its own line, so the tab buttons and the count never wrap or crowd at a narrow width. The row keeps one height in both modes, so entering or leaving edit mode moves no tile; sorting is offered only outside edit mode. Nothing in the row wraps, since a second line would outgrow it. When the count's full text does not fit beside the labelled trash button the count shows only its number; when not even the number fits there, the trash button becomes an icon with the same name and tooltip, and the count is its full text if that fits beside the icon, else its number, which is never cut short. Screen readers always get the full count text and the trash button's name. The measures are invisible copies and the row's own width, never the forms on screen. The row is not selectable, so a hold that ends on it starts no text selection. -->
                <div class="relative mt-2 h-8 flex items-center gap-2 select-none [-webkit-touch-callout:none]" bind:this={rowEl}>
                    {#if editing}
                        <span class="sr-only" aria-live="polite">{countFull}</span>
                        <div class="min-w-0 flex-1 text-sm" class:flex-none={rowForms.iconTrash && rowForms.count === 'number'}>
                            <span class="block text-textcolor2" class:truncate={!(rowForms.iconTrash && rowForms.count === 'number')} class:whitespace-nowrap={rowForms.iconTrash && rowForms.count === 'number'} aria-hidden="true">{countShown}</span>
                        </div>
                        <span class="invisible absolute left-0 top-0 whitespace-nowrap pointer-events-none text-sm" aria-hidden="true" bind:this={countProbe}>{countFull}</span>
                        <span class="invisible absolute left-0 top-0 whitespace-nowrap pointer-events-none text-sm" aria-hidden="true" bind:this={numberProbe}>{picks.size}</span>
                        <span class="invisible absolute left-0 top-0 whitespace-nowrap pointer-events-none border px-2 py-1 text-sm" aria-hidden="true" bind:this={labelProbe}>{language.othersUi.editMoveToTrash}</span>
                        <button
                            bind:this={groupBtn}
                            class="shrink-0 flex items-center justify-center h-8 w-8 rounded-md border border-darkborderc bg-darkbutton text-textcolor hover:bg-selected transition-colors duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            aria-label={language.othersUi.editGroup}
                            title={language.othersUi.editGroup}
                            disabled={!groupAvailable || trashing}
                            onclick={() => { groupPicked() }}
                        >
                            <FolderPlusIcon size={16} />
                        </button>
                        <button
                            bind:this={moveBtn}
                            class="shrink-0 flex items-center justify-center h-8 w-8 rounded-md border border-darkborderc bg-darkbutton text-textcolor hover:bg-selected transition-colors duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            aria-label={language.othersUi.editMoveToFolder}
                            title={language.othersUi.editMoveToFolder}
                            disabled={!moveAvailable || trashing}
                            onclick={() => { void moveToFolderPicked() }}
                        >
                            <FolderInputIcon size={16} />
                        </button>
                        {#if rowForms.iconTrash}
                            <button
                                class="shrink-0 flex items-center justify-center h-8 w-8 rounded-md border border-red-600 bg-red-700 text-textcolor risu-on-danger hover:bg-red-600 focus:outline-hidden risu-focus-ring shadow-xs transition-colors duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                aria-label={language.othersUi.editMoveToTrash}
                                title={language.othersUi.editMoveToTrash}
                                disabled={picks.size === 0 || trashing}
                                onclick={() => { void trashPicked() }}
                            >
                                <TrashIcon size={16} />
                            </button>
                        {:else}
                            <Button styled="danger" size="sm" className="shrink-0 whitespace-nowrap" disabled={picks.size === 0 || trashing} onclick={() => { void trashPicked() }}>
                                {language.othersUi.editMoveToTrash}
                            </Button>
                        {/if}
                    {:else}
                        <label class="flex items-center gap-2 text-textcolor2 text-sm">
                            <span id="{uid}-sort-label">{language.othersUi.sortLabel}</span>
                            <SelectInput size="sm" labelId="{uid}-sort-label" value={sort} onchange={(event) => chooseSort(event.currentTarget.value)}>
                                <option value="order">{language.othersUi.sortMyOrder}</option>
                                <option value="recent">{language.recent}</option>
                                <option value="name">{language.name}</option>
                            </SelectInput>
                        </label>
                    {/if}
                </div>
            {/if}
        </div>
        <!-- The header above stays on screen; each tab below is the only scroller of its content. -->
        {#if selected === 0}

            <div class="relative flex-1 min-h-0 flex flex-col">
                <!-- Vertical panning stays with the browser; the callout and text selection are off so a long press is the Grid's. The bottom padding lets the last row scroll clear of the floating button, and the scroll padding stops a focused tile above it. -->
                {#if libraryEmpty || libraryNoMatch}
                    {@render libraryEmptyState()}
                {:else}
                    <CharacterWindow bind:this={gridWindow} attach={attachGrid} class="flex-1 min-h-0 pb-16 scroll-pb-16 select-none [touch-action:pan-y] [-webkit-touch-callout:none]" layout="grid" rows={gridRowsFor} metrics={gridMetrics} fallbackHeight={gridMetrics.fallbackRowPx} resetToken={JSON.stringify([sort, found.query])} rowClass="flex justify-center supports-[justify-content:safe_center]:[justify-content:safe_center] gap-2 pb-2" card={gridCard} />
                {/if}
                <button
                    class="absolute bottom-3 right-6 z-10 flex items-center gap-1 px-4 py-2 rounded-full shadow-lg bg-darkbutton hover:bg-selected border border-darkborderc text-textcolor cursor-pointer"
                    onclick={() => { if (editing) { exitEdit() } else { enterEdit() } }}
                >
                    {#if editing}
                        <CheckIcon size={16} />
                        {language.othersUi.editDone}
                    {:else}
                        <PencilIcon size={16} />
                        {language.othersUi.editMode}
                    {/if}
                </button>
                <div class="sr-only" role="status" aria-atomic="true" data-grid-live>{liveText}</div>
            </div>
        {:else if selected === 1}
            {#if libraryEmpty || libraryNoMatch}
                {@render libraryEmptyState()}
            {:else}
                <CharacterWindow class="flex-1 min-h-0" rows={listRowsNow} fallbackHeight={LIST_ROW_FALLBACK_PX} resetToken={found.query} rowClass="pb-2" card={listCard} />
            {/if}
        {:else if selected === 2}
            <div class="flex-1 min-h-0 flex flex-col">
                <CharacterTrashList found={found} />
            </div>
        {:else if selected === 3}
            <div class="flex-1 min-h-0 flex flex-col">
                {#if libraryEmpty || libraryNoMatch}
                    {@render libraryEmptyState()}
                {:else}
                    <CharacterSimpleList endGrid={endGrid} hideTrash={true} results={found} onpick={pick} opening={(index) => openingIndex === index} {studio} />
                {/if}
            </div>
        {/if}
    </div>
    {#if memoTarget}
        <CharacterMemoDialog chaId={memoTarget.chaId} name={memoTarget.name || language.settingsPage.unnamed} initial={charMetaEntry(DBState.db, memoTarget.chaId)?.memo ?? ''} unreadable={metaIndex.kind === 'unreadable'} onclose={() => { memoFor = null }} />
    {/if}
    {#if logTarget}
        <CharacterLogDialog name={logTarget.name || language.settingsPage.unnamed} rows={logRows(charMetaEntry(DBState.db, logTarget.chaId))} onclose={() => { logFor = null }} />
    {/if}
</div>
