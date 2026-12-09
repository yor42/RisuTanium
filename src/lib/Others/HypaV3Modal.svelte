<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import WindowedSegment from "src/lib/UI/Windowed/WindowedSegment.svelte";
  import { createWindowHost } from "src/ts/windowing/windowHost.svelte";
  import { summaryRowKeys } from "./HypaV3Modal/summaryWindow";
  import { ChevronUpIcon, ChevronDownIcon } from "@lucide/svelte";
  import { 
    type SerializableSummary, 
    summarize,
  } from "src/ts/process/memory/hypav3";
  import { alertConfirm, alertInput, alertNormalWait } from "src/ts/alert";
  import { postToast, postUndoToast } from "src/ts/toast/toastHost.svelte";
  import { isImeComposing } from "src/ts/ime/compositionGuard";
  import { DBState, selectedCharID, hypaV3ModalOpen } from "src/ts/stores.svelte";
  import { language } from "src/lang";
  import { fillLang } from "src/lang/fill";
  import { translateHTML } from "src/ts/translator/translator";
  import { markCharacterForSave } from "src/ts/storage/characterSaveMarks";
  import { beginBusy } from "src/ts/process/memory/busyActions";
  import { mergedCreatedAt } from "src/ts/process/memory/hypaRecency";
  import { ensureCurrentModulesOrAlert } from "src/ts/process/moduleEnsure";
  import { hasModuleStubs } from "src/ts/process/moduleRefList";
  import {
    exportSummariesToChatLore,
    importChatLoreAsSummaries,
  } from "src/ts/process/memory/hypav3Lorebook";
  import { alertConfirmTwice } from "./HypaV3Modal/utils";
  import {
    applyKeepNewest,
    parseKeepCount,
    planKeepNewest,
    undoKeepNewest,
    type KeepNewestRecord,
  } from "./HypaV3Modal/keepNewest";
  import ModalHeader from "./HypaV3Modal/modal-header.svelte";
  import ModalSummaryItem from "./HypaV3Modal/modal-summary-item.svelte";
  import ModalFooter from "./HypaV3Modal/modal-footer.svelte";
  import CategoryManagerModal from "./HypaV3Modal/category-manager-modal.svelte";
  import TagManagerModal from "./HypaV3Modal/tag-manager-modal.svelte";
  import BulkEditActions from "./HypaV3Modal/bulk-edit-actions.svelte";
  import BulkResummaryResult from "./HypaV3Modal/bulk-resummary-result.svelte";

  const uid = $props.id();
  
  import type {
    SummaryItemState,
    ExpandedMessageState,
    SearchState,
    SearchResult,
    BulkResummaryState,
    CategoryManagerState,
    TagManagerState,
    BulkEditState,
    FilterState,
    UIState,
  } from "./HypaV3Modal/types";
  
  import {
    shouldShowSummary,
    isGuidLike,
    parseSelectionInput,
  } from "./HypaV3Modal/utils";
    import type { OpenAIChat } from "src/ts/process/index.svelte";

  const hypaV3Data = $derived(
    DBState.db.characters[$selectedCharID].chats[
      DBState.db.characters[$selectedCharID].chatPage
    ].hypaV3Data
  );

  let categories = $derived((() => {
    const savedCategories = hypaV3Data.categories || [];
    const uncategorized = { id: "", name: language.hypaV3Modal.unclassified };

    const hasUncategorized = savedCategories.some(c => c.id === "");

    if (hasUncategorized) {
      return [uncategorized, ...savedCategories.filter(c => c.id !== "")];
    } else {
      return [uncategorized, ...savedCategories];
    }
  })());

  let summaryItemStateMap = new WeakMap<SerializableSummary, SummaryItemState>();

  // Only the summary cards near the view are mounted; a card is keyed by its summary object.
  const SUMMARY_ROW_FALLBACK_PX = 160;
  let summaryScroller = $state<HTMLElement | null>(null);
  const windowHost = createWindowHost({ root: () => summaryScroller });
  onDestroy(() => windowHost.dispose());
  const summaryKeys = summaryRowKeys();
  const visibleSummaryKeys = $derived(
    hypaV3Data.summaries.flatMap((summary, i) =>
      isSummaryVisible(i) ? [summaryKeys.keyOf(summary)] : []
    )
  );
  const summaryIndexByKey = $derived(
    new Map(hypaV3Data.summaries.map((summary, i) => [summaryKeys.keyOf(summary), i]))
  );
  let expandedMessageState = $state<ExpandedMessageState>(null);
  let searchState = $state<SearchState>(null);
  let filterSelected = $state(false);
  let bulkResummaryState = $state<BulkResummaryState | null>(null);

  let categoryManagerState = $state<CategoryManagerState>({
    isOpen: false,
    editingCategory: null,
    selectedCategoryFilter: "all",
  });

  let tagManagerState = $state<TagManagerState>({
    isOpen: false,
    currentSummaryIndex: -1,
    editingTag: "",
    editingTagIndex: -1,
  });

  let bulkEditState = $state<BulkEditState>({
    isEnabled: false,
    selectedSummaries: new Set(),
    selectedCategory: "",
    bulkSelectInput: "",
  });

  let filterState = $state<FilterState>({
    showImportantOnly: false,
    selectedCategoryFilter: "all",
    isManualImportantToggle: false,
  });

  let uiState = $state<UIState>({
    collapsedSummaries: new Set(),
    dropdownOpen: false,
  });

  $effect.pre(() => {
    hypaV3Data?.summaries?.length;
    filterSelected;

    untrack(() => {
      DBState.db.characters[$selectedCharID].chats[
        DBState.db.characters[$selectedCharID].chatPage
      ].hypaV3Data ??= {
        summaries: [],
        categories: [{ id: "", name: language.hypaV3Modal.unclassified }],
        lastSelectedSummaries: [],
      };

      expandedMessageState = null;
      searchState = null;
      
      uiState.collapsedSummaries = new Set(hypaV3Data.summaries.map((_, index) => index));
    });
  });

  $effect(() => {
    if ($hypaV3ModalOpen) {
      const currentImportantCount = untrack(() => hypaV3Data.summaries.filter(s => s.isImportant).length);

      if (currentImportantCount > 0) {
        categoryManagerState.selectedCategoryFilter = "all";
        filterState.selectedCategoryFilter = "all";
        filterState.showImportantOnly = true;
      } else {
        categoryManagerState.selectedCategoryFilter = "";
        filterState.selectedCategoryFilter = "";
        filterState.showImportantOnly = false;
      }

      filterState.isManualImportantToggle = false;
    }
  });

  function handleToggleSummarySelection(summaryIndex: number) {
    supersedeBulkRun();
    const newSelection = new Set(bulkEditState.selectedSummaries);
    if (newSelection.has(summaryIndex)) {
      newSelection.delete(summaryIndex);
    } else {
      newSelection.add(summaryIndex);
    }
    bulkEditState.selectedSummaries = newSelection;
  }

  function handleOpenTagManager(summaryIndex: number) {
    tagManagerState.currentSummaryIndex = summaryIndex;
    tagManagerState.isOpen = true;
  }

  // Search functionality
  function onSearch(e: KeyboardEvent) {
    if (e.key === "Enter") {
      if (!searchState || !searchState.query.trim()) return;

      // Perform search
      performSearch(searchState.query, e.shiftKey);
    }
  }

  function performSearch(query: string, backward: boolean = false) {
    if (!searchState) return;

    // Reset results if query changed
    if (searchState.results.length === 0) {
      searchState.results = findAllMatches(query);
      searchState.currentResultIndex = -1;
    }

    // Navigate to next/previous result
    const result = getNextSearchResult(backward);
    if (result) {
      navigateToSearchResult(result);
    }
  }

  function findAllMatches(query: string): SearchResult[] {
    const results: SearchResult[] = [];
    const lowerQuery = query.toLowerCase();

    hypaV3Data.summaries.forEach((summary, summaryIndex) => {
      // Search in summary text
      const summaryText = summary.text.toLowerCase();
      let index = 0;
      while ((index = summaryText.indexOf(lowerQuery, index)) !== -1) {
        results.push({
          type: "summary",
          summaryIndex,
          start: index,
          end: index + query.length,
        });
        index += query.length;
      }

      // Search in chat memos (if they're GUIDs)
      if (isGuidLike(query)) {
        summary.chatMemos.forEach((chatMemo, memoIndex) => {
          if (chatMemo && chatMemo.toLowerCase().includes(lowerQuery)) {
            results.push({
              type: "chatmemo",
              summaryIndex,
              memoIndex,
            });
          }
        });
      }
    });

    return results;
  }

  // Each re-summarize or re-roll takes a new token; a result is written only if its token is
  // still current, so a run that was cancelled, replaced or invalidated writes nothing.
  let bulkRunToken = 0;

  function supersedeBulkRun() {
    bulkRunToken++;
    if (bulkResummaryState?.isProcessing) bulkResummaryState = null;
  }

  async function resummarizeBulkSelected() {
    if (bulkEditState.selectedSummaries.size < 2) return;

    const sortedIndices = Array.from(bulkEditState.selectedSummaries).sort((a, b) => a - b);
    const selectedSummaries = sortedIndices
      .map(index => hypaV3Data.summaries[index])
      .filter(summary => summary !== undefined);

    if (selectedSummaries.length < 2) {
      await alertNormalWait(fillLang(language.hypaV3Modal.reSummarizeFailed, { reason: language.hypaV3Modal.reSummarizeSelectionGoneMessage }));
      return;
    }

    const run = ++bulkRunToken;
    const busy = beginBusy('hypaBulk');

    try {
      bulkResummaryState = {
        isProcessing: true,
        result: null,
        heldSummaries: selectedSummaries,
        mergedChatMemos: [],
        isTranslating: false,
        translation: null
      };

      const selectedSummaryTexts = selectedSummaries.map(summary => summary.text);

      const oaiMessages: OpenAIChat[] = selectedSummaryTexts.map(text => ({
        role: "user",
        content: text
      }));

      const mergedChatMemos: string[] = [];
      for (const summary of selectedSummaries) {
        mergedChatMemos.push(...summary.chatMemos);
      }

      const uniqueChatMemos = [...new Set(mergedChatMemos)];

      // A failed wait has already alerted. A superseded run leaves the panel to the run that replaced it.
      if (hasModuleStubs() && !(await ensureCurrentModulesOrAlert())) {
        if (run === bulkRunToken) bulkResummaryState = null;
        return;
      }

      const resummary = await summarize(oaiMessages, true);

      if (run !== bulkRunToken) return;

      bulkResummaryState = {
        isProcessing: false,
        result: resummary,
        heldSummaries: selectedSummaries,
        mergedChatMemos: uniqueChatMemos,
        isTranslating: false,
        translation: null
      };

    } catch (error) {
      if (run !== bulkRunToken) return;
      console.error('Re-summarize Failed:', error);
      bulkResummaryState = null;
      await alertNormalWait(fillLang(language.hypaV3Modal.reSummarizeFailed, { reason: `${error.message || error}` }));
    } finally {
      busy.end();
    }
  }

  async function applyBulkResummary() {
    if (!bulkResummaryState || !bulkResummaryState.result) return;

    const sortedIndices = bulkResummaryState.heldSummaries
      .map(summary => hypaV3Data.summaries.indexOf(summary))
      .sort((a, b) => a - b);

    if (sortedIndices.length === 0 || sortedIndices[0] === -1) {
      bulkResummaryState = null;
      bulkEditState.selectedSummaries = new Set();
      await alertNormalWait(language.hypaV3Modal.bulkApplyChangedMessage);
      return;
    }

    if (!(await alertConfirm(language.hypaV3Modal.bulkApplyConfirm(sortedIndices.length, sortedIndices.length - 1)))) return;

    // Re-resolve after the dialog: the panel or the summaries may have changed while it was open.
    if (!bulkResummaryState || !bulkResummaryState.result) return;
    const confirmedIndices = bulkResummaryState.heldSummaries
      .map(summary => hypaV3Data.summaries.indexOf(summary))
      .sort((a, b) => a - b);
    if (confirmedIndices.length !== sortedIndices.length || confirmedIndices.some((v, i) => v !== sortedIndices[i])) return;

    const minIndex = sortedIndices[0];
    // The merge keeps the earliest source time, or none when any source is untimed; an untimed
    // result carries no createdAt key at all.
    const createdAt = mergedCreatedAt(bulkResummaryState.heldSummaries);

    hypaV3Data.summaries[minIndex] = {
      text: bulkResummaryState.result,
      chatMemos: bulkResummaryState.mergedChatMemos,
      isImportant: hypaV3Data.summaries[minIndex].isImportant,
      categoryId: hypaV3Data.summaries[minIndex].categoryId,
      tags: hypaV3Data.summaries[minIndex].tags,
      ...(createdAt === undefined ? {} : { createdAt })
    };

    for (let i = sortedIndices.length - 1; i > 0; i--) {
      hypaV3Data.summaries.splice(sortedIndices[i], 1);
    }
    
    uiState.collapsedSummaries = new Set(hypaV3Data.summaries.map((_, index) => index));
    
    bulkResummaryState = null;
    bulkEditState.selectedSummaries = new Set();
  }

  async function rerollBulkResummary() {
    if (!bulkResummaryState) return;
    
    const selectedSummaries = bulkResummaryState.heldSummaries;
    const run = ++bulkRunToken;
    const busy = beginBusy('hypaBulk');
    const panelBeforeClick = bulkResummaryState;

    try {
      bulkResummaryState = {
        ...bulkResummaryState,
        isProcessing: true,
        result: null,
        isTranslating: false,
        translation: null
      };

      const selectedSummaryTexts = selectedSummaries.map(summary => summary.text);
      
      const oaiMessages: OpenAIChat[] = selectedSummaryTexts.map(text => ({
        role: "user",
        content: text
      }));
      
      // A failed wait has already alerted. The earlier panel comes back only while this run is still current, and
      // without a translation that was running when it was captured.
      if (hasModuleStubs() && !(await ensureCurrentModulesOrAlert())) {
        if (run === bulkRunToken) {
          bulkResummaryState = { ...panelBeforeClick, isTranslating: false, translation: null };
        }
        return;
      }

      const resummary = await summarize(oaiMessages, true);

      if (run !== bulkRunToken || !bulkResummaryState) return;

      bulkResummaryState = {
        ...bulkResummaryState,
        isProcessing: false,
        result: resummary,
        isTranslating: false,
        translation: null
      };

    } catch (error) {
      if (run !== bulkRunToken) return;
      console.error('Re-summarize Retry Failed:', error);
      bulkResummaryState = null;
      await alertNormalWait(fillLang(language.hypaV3Modal.reSummarizeRetryFailed, { reason: `${error.message || error}` }));
    } finally {
      busy.end();
    }
  }

  function cancelBulkResummary() {
    supersedeBulkRun();
    bulkResummaryState = null;
    bulkEditState.selectedSummaries = new Set();
  }

  async function toggleBulkResummaryTranslation(regenerate: boolean = false) {
    if (!bulkResummaryState || !bulkResummaryState.result) return;
    
    if (bulkResummaryState.isTranslating) return;

    if (bulkResummaryState.translation) {
      bulkResummaryState.translation = null;
      return;
    }

    bulkResummaryState.isTranslating = true;
    bulkResummaryState.translation = language.loadingEllipsis;

    try {
      const result = await translateHTML(bulkResummaryState.result, false, "", -1, regenerate);
      
      bulkResummaryState.translation = result;
    } catch (error) {
      bulkResummaryState.translation = fillLang(language.hypaV3Modal.translationFailed, { error: `${error}` });
    } finally {
      bulkResummaryState.isTranslating = false;
    }
  }

  async function handleResetData() {
    const char = DBState.db.characters[$selectedCharID];
    const chat = char.chats[char.chatPage];

    if (
      await alertConfirmTwice(
        language.hypaV3Modal.resetConfirmMessage,
        language.hypaV3Modal.resetConfirmSecondMessage
      )
    ) {
      if (!DBState.db.characters.includes(char) || !char.chats.includes(chat)) return;

      chat.hypaV3Data = {
        summaries: [],
      };
      markCharacterForSave(char.chaId);
    }
  }

  async function handleExportToLorebook() {
    const char = DBState.db.characters[$selectedCharID];

    await exportSummariesToChatLore(char, char?.chats?.[char.chatPage]);
  }

  async function handleImportFromLorebook() {
    const char = DBState.db.characters[$selectedCharID];
    const added = await importChatLoreAsSummaries(
      char,
      char?.chats?.[char.chatPage]
    );

    // Selection is index-based and the import prepends, so every held index would name another summary.
    if (added > 0) {
      bulkEditState.selectedSummaries = new Set();
    }
  }

  // Names the chat's summary data the run touched, so Undo can find it again without the modal's selection.
  function currentHolder(chaId: string, chat: unknown) {
    const char = DBState.db.characters.find((c) => c.chaId === chaId);

    if (!char || !char.chats.includes(chat as never)) return null;

    return (chat as { hypaV3Data?: { summaries: SerializableSummary[] } }).hypaV3Data ?? null;
  }

  async function handleKeepNewest() {
    const char = DBState.db.characters[$selectedCharID];
    const chat = char?.chats?.[char.chatPage];
    const holder = chat?.hypaV3Data;

    if (!char || !chat || !holder || holder.summaries.length === 0) {
      postToast({ kind: "info", text: language.hypaV3Modal.keepNewestNothing });
      return;
    }

    const answer = await alertInput(language.hypaV3Modal.keepNewestPrompt, undefined, "", { cancel: "" });
    const keepCount = parseKeepCount(answer ?? "");

    if (keepCount === null) {
      if (answer) postToast({ kind: "warning", text: language.hypaV3Modal.keepNewestInvalid });
      return;
    }

    const plan = planKeepNewest(holder.summaries, keepCount);

    if (plan.removedCount === 0) {
      postToast({ kind: "info", text: language.hypaV3Modal.keepNewestNothing });
      return;
    }

    if (!(await alertConfirm(language.hypaV3Modal.keepNewestConfirm(plan.removedCount, plan.keep.length, plan.starredOutsideNewest)))) return;

    // The dialog was open: the data, the character or the summaries may have changed meanwhile.
    if (
      !DBState.db.characters.includes(char) ||
      !char.chats.includes(chat) ||
      chat.hypaV3Data !== holder ||
      planKeepNewest(holder.summaries, keepCount).keep.length !== plan.keep.length ||
      planKeepNewest(holder.summaries, keepCount).keep.some((s, i) => s !== plan.keep[i])
    ) {
      postToast({ kind: "warning", text: language.hypaV3Modal.keepNewestChanged });
      return;
    }

    const record: KeepNewestRecord | null = applyKeepNewest(holder, plan);

    if (!record) return;

    markCharacterForSave(char.chaId);
    handleSummariesRemoved();

    postUndoToast({
      text: language.hypaV3Modal.keepNewestDone(plan.removedCount),
      actionLabel: language.uiCommon.undo,
      action: {
        id: "hypa-keep-newest",
        failedText: language.hypaV3Modal.keepNewestUndoRefused,
        run: () => {
          if (!undoKeepNewest(record, currentHolder(char.chaId, chat))) {
            return { ok: false, text: language.hypaV3Modal.keepNewestUndoRefused };
          }

          markCharacterForSave(char.chaId);
          handleSummariesRemoved();

          return { ok: true, text: language.hypaV3Modal.keepNewestUndone(plan.removedCount) };
        },
      },
    });
  }

  function handleSummariesRemoved() {
    supersedeBulkRun();
    bulkResummaryState = null;
    bulkEditState.selectedSummaries = new Set();
  }

  function handleToggleBulkEditMode() {
    bulkEditState.isEnabled = !bulkEditState.isEnabled;
    if (!bulkEditState.isEnabled) {
      supersedeBulkRun();
      bulkEditState.selectedSummaries = new Set();
    }
  }

  function handleBulkEditClearSelection() {
    supersedeBulkRun();
    bulkEditState.selectedSummaries = new Set();
  }

  function handleBulkEditUpdateSelectedCategory(categoryId: string) {
    bulkEditState.selectedCategory = categoryId;
  }

  function handleBulkEditUpdateBulkSelectInput(input: string) {
    bulkEditState.bulkSelectInput = input;
  }

  function handleBulkEditApplyCategory() {
    if (bulkEditState.selectedSummaries.size === 0) return;

    for (const summaryIndex of bulkEditState.selectedSummaries) {
      hypaV3Data.summaries[summaryIndex].categoryId = bulkEditState.selectedCategory || undefined;
    }

    handleBulkEditClearSelection();
  }

  function handleBulkEditToggleImportant() {
    if (bulkEditState.selectedSummaries.size === 0) return;
    const selectedIndices = Array.from(bulkEditState.selectedSummaries);
    const hasNonImportant = selectedIndices.some(index => !hypaV3Data.summaries[index].isImportant);

    selectedIndices.forEach(index => {
      const summary = hypaV3Data.summaries[index];
      hasNonImportant ? summary.isImportant = true : summary.isImportant = false;
    });
    handleBulkEditClearSelection();
  }

  function handleBulkEditParseAndSelectSummaries() {
    if (!bulkEditState.bulkSelectInput.trim()) return;
    
    const newSelection = parseSelectionInput(bulkEditState.bulkSelectInput, hypaV3Data.summaries.length);
    const filteredSelection = new Set<number>();
    
    for (const index of newSelection) {
      if (shouldShowSummary(hypaV3Data.summaries[index], index, filterState.showImportantOnly, filterState.selectedCategoryFilter)) {
        filteredSelection.add(index);
      }
    }

    supersedeBulkRun();
    bulkEditState.selectedSummaries = filteredSelection;
    bulkEditState.bulkSelectInput = "";
  }

  function handleOpenCategoryManager() {
    categoryManagerState.isOpen = true;
  }

  function handleCategoryFilter(categoryId: string) {
    filterState.selectedCategoryFilter = categoryId;
  }

  function handleToggleCollapse(summaryIndex: number) {
    const newCollapsed = new Set(uiState.collapsedSummaries);
    if (newCollapsed.has(summaryIndex)) {
      newCollapsed.delete(summaryIndex);
    } else {
      newCollapsed.add(summaryIndex);
    }
    uiState.collapsedSummaries = newCollapsed;
  }

  function getNextSearchResult(backward: boolean): SearchResult | null {
    if (!searchState || searchState.results.length === 0) return null;

    let nextIndex: number;

    if (searchState.requestedSearchFromIndex !== -1) {
      const fromSummaryIndex = searchState.requestedSearchFromIndex;

      nextIndex = backward
        ? searchState.results.findLastIndex(
            (r) => r.summaryIndex <= fromSummaryIndex
          )
        : searchState.results.findIndex(
            (r) => r.summaryIndex >= fromSummaryIndex
          );

      if (nextIndex === -1) {
        nextIndex = backward ? searchState.results.length - 1 : 0;
      }

      searchState.requestedSearchFromIndex = -1;
    } else {
      const delta = backward ? -1 : 1;

      nextIndex =
        (searchState.currentResultIndex + delta + searchState.results.length) %
        searchState.results.length;
    }

    searchState.currentResultIndex = nextIndex;
    return searchState.results[nextIndex];
  }

  async function navigateToSearchResult(result: SearchResult) {
    searchState.isNavigating = true;

    // The card may be outside the mounted window: mount it before reading its refs.
    await windowHost.reveal(
      summaryKeys.keyOf(hypaV3Data.summaries[result.summaryIndex]),
      { scroll: false }
    );
    if (!searchState) return;

    if (result.type === "summary") {
      const summary = hypaV3Data.summaries[result.summaryIndex];
      const summaryItemState = summaryItemStateMap.get(summary);
      const textarea = summaryItemState?.originalRef;
      if (!textarea) {
        // The card was unmounted while it was being revealed.
        searchState.isNavigating = false;
        return;
      }

      // Scroll to element
      textarea.scrollIntoView({
        behavior: "instant",
        block: "center",
      });

      if (result.start === result.end) {
        searchState.isNavigating = false;
        return;
      }

      // Scroll to query
      textarea.setSelectionRange(result.start, result.end);
      scrollToSelection(textarea);

      // Highlight query on desktop environment
      if (!("ontouchend" in window)) {
        // Make readonly temporarily
        textarea.readOnly = true;
        textarea.focus();
        window.setTimeout(() => {
          searchState?.ref?.focus(); // Restore focus to search bar
          textarea.readOnly = false; // Remove readonly after focus moved
        }, 300);
      }
    } else {
      const summary = hypaV3Data.summaries[result.summaryIndex];
      const summaryItemState = summaryItemStateMap.get(summary);
      const button = summaryItemState?.chatMemoRefs[result.memoIndex];
      if (!button) {
        searchState.isNavigating = false;
        return;
      }

      // Scroll to element
      button.scrollIntoView({
        behavior: "instant",
        block: "center",
      });

      // Highlight chatMemo
      button.classList.add("ring-2", "ring-borderc");

      // Remove highlight after a short delay
      window.setTimeout(() => {
        button.classList.remove("ring-2", "ring-borderc");
      }, 1000);
    }

    searchState.isNavigating = false;
  }

  function scrollToSelection(textarea: HTMLTextAreaElement) {
    const { selectionStart, selectionEnd } = textarea;

    if (
      selectionStart === null ||
      selectionEnd === null ||
      selectionStart === selectionEnd
    ) {
      return; // Exit if there is no selected text
    }

    // Calculate the text before the selected position based on the textarea's text
    const textBeforeSelection = textarea.value.substring(0, selectionStart);

    // Use a temporary DOM element to calculate the exact position of the selected text
    const tempDiv = document.createElement("div");
    tempDiv.style.position = "absolute";
    tempDiv.style.whiteSpace = "pre-wrap";
    tempDiv.style.overflowWrap = "break-word";
    tempDiv.style.font = window.getComputedStyle(textarea).font;
    tempDiv.style.width = `${textarea.offsetWidth}px`;
    tempDiv.style.visibility = "hidden"; // Set it to be invisible

    tempDiv.textContent = textBeforeSelection;
    document.body.appendChild(tempDiv);

    // Calculate the position of the selected text within the textarea
    const selectionTop = tempDiv.offsetHeight;
    document.body.removeChild(tempDiv);

    // Adjust the scroll so that the selected text is centered on the screen
    textarea.scrollTop = selectionTop - textarea.clientHeight / 2;
  }

  function isSummaryVisible(index: number): boolean {
    const summary = hypaV3Data.summaries[index];
    
    // Use the new shouldShowSummary utility function
    return shouldShowSummary(
      summary, 
      index, 
      filterState.showImportantOnly, 
      filterState.selectedCategoryFilter
    ) && (
      !filterSelected ||
      !hypaV3Data.metrics ||
      hypaV3Data.metrics.lastImportantSummaries.includes(index) ||
      hypaV3Data.metrics.lastRecentSummaries.includes(index) ||
      hypaV3Data.metrics.lastSimilarSummaries.includes(index) ||
      hypaV3Data.metrics.lastRandomSummaries.includes(index)
    );
  }

  function isHypaV2ConversionPossible(): boolean {
    const char = DBState.db.characters[$selectedCharID];
    const chat = char.chats[DBState.db.characters[$selectedCharID].chatPage];

    return chat.hypaV3Data?.summaries?.length === 0 && chat.hypaV2Data != null;
  }

  function convertHypaV2ToV3(): { success: boolean; error?: string } {
    try {
      const char = DBState.db.characters[$selectedCharID];
      const chat = char.chats[DBState.db.characters[$selectedCharID].chatPage];
      const hypaV2Data = chat.hypaV2Data;

      if (chat.hypaV3Data?.summaries?.length > 0) {
        return {
          success: false,
          error: language.hypaV3Modal.convertErrorV3Exists,
        };
      }

      if (!hypaV2Data) {
        return {
          success: false,
          error: language.hypaV3Modal.convertErrorV2Missing,
        };
      }

      if (hypaV2Data.mainChunks.length === 0) {
        return {
          success: false,
          error: language.hypaV3Modal.convertErrorNoMainChunks,
        };
      }

      for (let i = 0; i < hypaV2Data.mainChunks.length; i++) {
        const mainChunk = hypaV2Data.mainChunks[i];

        if (!Array.isArray(mainChunk.chatMemos)) {
          return {
            success: false,
            error: fillLang(language.hypaV3Modal.convertErrorChunkNotArray, { index: i }),
          };
        }

        if (mainChunk.chatMemos.length === 0) {
          return {
            success: false,
            error: fillLang(language.hypaV3Modal.convertErrorChunkEmpty, { index: i }),
          };
        }
      }

      const newHypaV3Data = {
        summaries: hypaV2Data.mainChunks.map((mainChunk) => ({
          text: mainChunk.text,
          chatMemos: [...mainChunk.chatMemos],
          isImportant: false,
        })),
      };

      chat.hypaV3Data = newHypaV3Data;

      return {
        success: true,
      };
    } catch (error) {
      return {
        success: false,
        error: fillLang(language.hypaV3Modal.convertErrorUnexpected, { message: `${error.message}` }),
      };
    }
  }

  type DualActionParams = {
    onMainAction?: () => void;
    onAlternativeAction?: () => void;
  };
</script>

<!-- hypaV3Data is created by the $effect.pre above, which blocks can run ahead of -->
{#if hypaV3Data}
  <!-- Modal Backdrop -->
  <div data-part="modal-hypa-v3" class="fixed inset-0 z-40 p-1 sm:p-2 bg-black/50">
    <!-- Modal Wrapper -->
    <div class="flex justify-center w-full h-full">
      <!-- Modal Window -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div data-part="modal-frame"
        class="flex flex-col w-full max-w-3xl p-3 rounded-lg sm:p-6 bg-darkbg {hypaV3Data
          .summaries.length === 0
          ? 'h-fit'
          : 'h-full'}"
        onclick={(e) => {
          e.stopPropagation();
          uiState.dropdownOpen = false;
        }}
      >
        <!-- Header -->
        <ModalHeader
          bind:searchState
          bind:filterImportant={filterState.showImportantOnly}
          bind:dropdownOpen={uiState.dropdownOpen}
          bind:filterSelected
          {bulkEditState}
          {categoryManagerState}
          {filterState}
          {uiState}
          {hypaV3Data}
          onResetData={handleResetData}
          onToggleBulkEditMode={handleToggleBulkEditMode}
          onOpenCategoryManager={handleOpenCategoryManager}
          onExportToLorebook={handleExportToLorebook}
          onImportFromLorebook={handleImportFromLorebook}
          onKeepNewest={handleKeepNewest}
        />

        <!-- Scrollable Container -->
        <div data-part="modal-body" class="flex flex-col gap-2 overflow-y-auto sm:gap-4" tabindex="-1" bind:this={summaryScroller}>
          {#if hypaV3Data.summaries.length === 0}
            <!-- Conversion Section -->
            {#if isHypaV2ConversionPossible()}
              <div data-part="modal-controls"
                class="flex flex-col p-2 border rounded-lg sm:p-4 border-darkborderc bg-bgcolor/50"
              >
                <div class="flex flex-col items-center">
                  <div data-part="modal-text" class="my-1 text-center sm:my-2 text-textcolor">
                    {language.hypaV3Modal.convertLabel}
                  </div>
                  <button data-part="modal-action"
                    class="px-4 py-2 my-1 font-semibold transition-colors rounded-md sm:my-2 text-textcolor bg-darkbutton hover:bg-borderc risu-hover-on-borderc"
                    tabindex="-1"
                    onclick={async () => {
                      const conversionResult = convertHypaV2ToV3();

                      if (conversionResult.success) {
                        await alertNormalWait(
                          language.hypaV3Modal.convertSuccessMessage
                        );
                      } else {
                        await alertNormalWait(
                          language.hypaV3Modal.convertErrorMessage.replace(
                            "{0}",
                            conversionResult.error
                          )
                        );
                      }
                    }}
                  >
                    {language.hypaV3Modal.convertButton}
                  </button>
                </div>
              </div>
            {:else}
              <div data-part="modal-text" class="p-4 text-center sm:p-3 md:p-4 text-textcolor2">
                {language.hypaV3Modal.noSummariesLabel}
              </div>
            {/if}

            <!-- Search Bar -->
          {:else if searchState}
            <div data-part="modal-controls" class="sticky top-0 p-2 sm:p-3 bg-bgcolor">
              <div class="flex items-center gap-2">
                <div class="relative flex items-center flex-1">
                  <form
                    class="w-full"
                    onsubmit={(e) => {
                      e.preventDefault();
                      onSearch({ key: "Enter" } as KeyboardEvent);
                    }}
                  >
                    <span id="{uid}-search" class="sr-only">{language.search}</span>
                    <input data-part="modal-field"
                      class="w-full px-2 py-2 border rounded-sm sm:px-4 sm:py-3 border-darkborderc focus:outline-hidden risu-focus-ring text-textcolor bg-darkbg"
                      aria-labelledby="{uid}-search"
                      aria-describedby="{uid}-search"
                      placeholder={language.hypaV3Modal.searchPlaceholder}
                      bind:this={searchState.ref}
                      bind:value={searchState.query}
                      oninput={() => {
                        if (searchState) {
                          searchState.results = [];
                          searchState.currentResultIndex = -1;
                        }
                      }}
                      onkeydown={(e) => {
                        if (e.key === "Enter" && isImeComposing(e)) return;
                        onSearch(e);
                      }}
                    />
                  </form>

                  {#if searchState.results.length > 0}
                    <span data-part="modal-text"
                      class="absolute right-3 top-1/2 -translate-y-1/2 px-1.5 sm:px-3 py-1 sm:py-2 rounded-sm text-sm font-semibold text-textcolor bg-darkbutton/65"
                    >
                      {searchState.currentResultIndex + 1}/{searchState.results
                        .length}
                    </span>
                  {/if}
                </div>

                <!-- Previous Button -->
                <button data-part="modal-action"
                  class="p-2 transition-colors text-textcolor2 hover:text-textcolor"
                  tabindex="-1"
                  aria-label={language.chatShellFindPrev}
                  onclick={() => {
                    onSearch({ shiftKey: true, key: "Enter" } as KeyboardEvent);
                  }}
                >
                  <ChevronUpIcon class="w-6 h-6" aria-hidden="true" />
                </button>

                <!-- Next Button -->
                <button data-part="modal-action"
                  class="p-2 transition-colors text-textcolor2 hover:text-textcolor"
                  tabindex="-1"
                  aria-label={language.chatShellFindNext}
                  onclick={() => {
                    onSearch({ key: "Enter" } as KeyboardEvent);
                  }}
                >
                  <ChevronDownIcon class="w-6 h-6" aria-hidden="true" />
                </button>
              </div>
            </div>
          {/if}

          <!-- Summaries List -->
          <WindowedSegment
            host={windowHost}
            keys={visibleSummaryKeys}
            height={{ fallback: SUMMARY_ROW_FALLBACK_PX }}
            class="flex flex-col gap-2 sm:gap-4"
          >
            {#snippet item(key)}
              {@const i = summaryIndexByKey.get(key) ?? 0}
              <!-- Summary Item  -->
              <ModalSummaryItem
                summaryIndex={i}
                {hypaV3Data}
                {summaryItemStateMap}
                bind:expandedMessageState
                bind:searchState
                {filterSelected}
                {categories}
                {bulkEditState}
                {uiState}
                onToggleSummarySelection={handleToggleSummarySelection}
                onOpenTagManager={handleOpenTagManager}
                onToggleCollapse={handleToggleCollapse}
                onSummariesRemoved={handleSummariesRemoved}
              />
            {/snippet}
          </WindowedSegment>

          <!-- Footer -->
          <ModalFooter {hypaV3Data} />
        </div>

        <!-- Bulk Resummary Result -->
        <BulkResummaryResult
          {bulkResummaryState}
          onToggleTranslation={toggleBulkResummaryTranslation}
          onReroll={rerollBulkResummary}
          onApply={applyBulkResummary}
          onCancel={cancelBulkResummary}
        />

        <!-- Bulk Edit Actions -->
        <BulkEditActions
          {bulkEditState}
          {categories}
          showImportantOnly={filterState.showImportantOnly}
          selectedCategoryFilter={filterState.selectedCategoryFilter}
          onResummarize={resummarizeBulkSelected}
          onClearSelection={handleBulkEditClearSelection}
          onUpdateSelectedCategory={handleBulkEditUpdateSelectedCategory}
          onUpdateBulkSelectInput={handleBulkEditUpdateBulkSelectInput}
          onApplyCategory={handleBulkEditApplyCategory}
          onToggleImportant={handleBulkEditToggleImportant}
          onParseAndSelectSummaries={handleBulkEditParseAndSelectSummaries}
        />
      </div>
    </div>
  </div>

  <!-- Component Modals -->
  <CategoryManagerModal
    bind:categoryManagerState
    bind:searchState
    {filterState}
    onCategoryFilter={handleCategoryFilter}
  />

  <TagManagerModal
    bind:tagManagerState
  />
{/if}
