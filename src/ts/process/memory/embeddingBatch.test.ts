import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { countVoyageTokens } from "src/ts/tokenizerInstance";
import type { HypaModel } from "./embeddingModels";
import { batchByTokenBudget, countEmbeddingTokens, countUtf8Bytes, getEmbeddingTokenCounter } from "./embeddingBatch";

vi.mock("src/ts/tokenizerInstance", () => ({ countVoyageTokens: vi.fn() }));

describe("countUtf8Bytes", () => {
    it.each([["a", 1], ["가", 3], ["🙂", 4]] as const)("counts %s as %i bytes", (text, bytes) => {
        expect(countUtf8Bytes(text)).toBe(bytes);
    });
});

describe("batchByTokenBudget", () => {
    it.each([
        [[60_000, 60_000], [[0], [1]]],
        [[50_000, 50_000, 10_000], [[0, 1, 2]]],
        [[200_000, 1_000, 1_000], [[0], [1, 2]]],
        [[55_000, 55_000], [[0, 1]]],
    ])("batches token counts %j", (counts, expected) => {
        const items = counts.map((_, index) => index);
        expect(batchByTokenBudget(items, counts, 50)).toEqual(expected);
    });

    it("respects the item limit and preserves order", () => {
        const items = Array.from({ length: 120 }, (_, index) => index);
        const batches = batchByTokenBudget(items, items.map(() => 1), 50);
        expect(batches.map(batch => batch.length)).toEqual([50, 50, 20]);
        expect(batches.flat()).toEqual(items);
    });

    it("returns no batches for no items", () => {
        expect(batchByTokenBudget([], [], 50)).toEqual([]);
    });
});

describe("getEmbeddingTokenCounter", () => {
    it.each<[HypaModel, string | undefined]>([
        ["voyageContext3", undefined],
        ["voyageContext4", undefined],
        ["custom", "voyage-3-large"],
        ["custom", "  Voyage-3-Large "],
    ])("uses Voyage for %s / %s", (model, name) => {
        expect(getEmbeddingTokenCounter(model, name)).toBe(countVoyageTokens);
    });

    it.each<[HypaModel, string | undefined]>([
        ["custom", "text-embedding-3-small"],
        ["custom", ""],
        ["custom", undefined],
        ["openai3large", undefined],
        ["ada", undefined],
        ["openai3small", undefined],
    ])("uses bytes for %s / %s", (model, name) => {
        expect(getEmbeddingTokenCounter(model, name)).toBe(countUtf8Bytes);
    });
});

describe("countEmbeddingTokens", () => {
    beforeEach(() => {
        vi.mocked(countVoyageTokens).mockReset();
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("counts a non-Voyage wave by bytes without touching the tokenizer", async () => {
        expect(await countEmbeddingTokens("openai3small", undefined, ["a", "가"])).toEqual([1, 3]);
        expect(countVoyageTokens).not.toHaveBeenCalled();
    });

    it("returns an empty wave without a tokenizer call", async () => {
        expect(await countEmbeddingTokens("voyageContext4", undefined, [])).toEqual([]);
        expect(countVoyageTokens).not.toHaveBeenCalled();
    });

    it("counts a Voyage wave with the Voyage counter, one call per text", async () => {
        vi.mocked(countVoyageTokens).mockImplementation(async text => text.length * 10);
        expect(await countEmbeddingTokens("voyageContext3", undefined, ["a", "bb"])).toEqual([10, 20]);
        expect(countVoyageTokens).toHaveBeenCalledTimes(2);
    });

    // A failing load counts the wave by bytes with one load attempt and one warning; the next wave tries again.
    it("T20a: a failed load counts the wave by bytes, warns once, and the next wave retries", async () => {
        vi.mocked(countVoyageTokens).mockRejectedValue(new Error("no vocabulary"));
        expect(await countEmbeddingTokens("voyageContext4", undefined, ["a", "bb", "가"])).toEqual([1, 2, 3]);
        expect(countVoyageTokens).toHaveBeenCalledTimes(1);
        expect(console.warn).toHaveBeenCalledTimes(1);

        vi.mocked(countVoyageTokens).mockReset().mockImplementation(async text => text.length * 10);
        expect(await countEmbeddingTokens("voyageContext4", undefined, ["a", "bb", "가"])).toEqual([10, 20, 10]);
    });

    it("a later per-text failure counts that text by bytes with one warning for the wave", async () => {
        vi.mocked(countVoyageTokens).mockImplementation(async text => {
            if (text !== "a") throw new Error("late failure");
            return 7;
        });
        expect(await countEmbeddingTokens("voyageContext3", undefined, ["a", "bb", "가"])).toEqual([7, 2, 3]);
        expect(console.warn).toHaveBeenCalledTimes(1);
    });

    it("T9: a wave summing exactly 110,000 is one batch and one more is two", async () => {
        vi.mocked(countVoyageTokens).mockImplementation(async text => Number(text));
        const texts = ["60000", "50000"];
        expect(batchByTokenBudget(texts, await countEmbeddingTokens("voyageContext4", undefined, texts), 50)).toEqual([texts]);
        const over = ["60000", "50001"];
        expect(batchByTokenBudget(over, await countEmbeddingTokens("voyageContext4", undefined, over), 50)).toEqual([["60000"], ["50001"]]);
    });
});
