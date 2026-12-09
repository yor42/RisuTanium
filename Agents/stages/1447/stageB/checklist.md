# #1447 Stage B MC-329 implementation checklist (Gate 1 round 3 [EDITORIAL], plan v3 F1698D26)

1. R3-E1 (plan section 11, M78): M78's first-life half is "`scriptSeal` released before `reload` on the first-life path" (for example beside `held.release(true)`). A release inside `finally` is equivalent on that path, because the first-life branch returns a promise that never settles, so the `finally` never runs. Do not record a "survived" for the `finally` form.
