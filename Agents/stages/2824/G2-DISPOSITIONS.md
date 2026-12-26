# #2824 Gate 2 dispositions (r1, [EDITORIAL] at a7ba161e7)

| Finding | Disposition |
|---|---|
| E1 | FIX, stricter than the reviewer. Moving a full `.rtb` to a phone and back is occasional use, works on main, and must not cost a sign-in. Mechanism below. |
| E2 | FIX in the readme. |
| E3 | Comment in `connectAll` corrected; one line in the PR body. No code change: the call was allowed when it began. |
| E4 | FIX. gzip, deflate and br answers are decoded under the same 64 KiB limit; main accepted them. |
| E5 | FIX by a test that proves the cached token is gone (a new entry for the same sign-in after `forget` does not answer the old access token), or a true title if that cannot be observed. |
| Improvements | The three tests for surviving mutants are added. The `mcplib.ts` console line stays (unchanged, no token in it). |

## Mechanism for E1
The server must know whether a page's token is older than its own or came from elsewhere (a restored `.rtb`, a rollback, an old tab).
- An entry gets `known`: SHA-256 hashes of the refresh tokens that a saved copy may hold, which are those a caller sent and those the server handed to a page (`token` with `refresh`, and `sync`). At most 32, oldest dropped first. A token that only the server has seen is not added, so many renewals with no page open do not use up the list. The runner sends the same saved token each time, which adds nothing.
- A hash is in the file before the token it names is answered, under the same rules as a renewed token.
- A page's token is `foreign` when the entry holds a live token, the page's token is not empty, is not that token and is not in `known`.
- `sync`: a foreign token gets no change.
- `token` with a foreign token: the cached access token is not used, and the page's token is tried first, the stored one second. Success stores the result as today. `invalid_grant` for the page's token adds it to `known` and moves on to the stored one. Any other failure changes nothing.
- A token that is not foreign: as today (cached token, then the stored one first).
- An entry without `known` is valid and counts as an empty list. No released version wrote this file.

## Left as they are (reported in `rem-1.md`)
Both need a page whose token is older than the server's and not in `known`: a backup or rollback from before the server knew the sign-in, or a token pushed out by 32 newer ones. main sends the same used token in that case. Rare, one line in the PR body.
- H1: a provider that ends the whole sign-in when a used token is sent again ends the newer one too.
- H2: a provider that answers a used token with something other than `invalid_grant` leaves the page on it until a new sign-in.
