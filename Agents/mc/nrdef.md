# nrdef decisions (#2566 native inflate of deflated `.rtb` asset entries)

MC block MC-15300..MC-15309. Asked 2026-12-22 by the nrdef ticket session; lane A folds these entries.

### MC-15300 — Native inflate device rows DV-DEF1/2 run in the #2566 PR; DV-DEF3 folds into #2507, 2026-12-22

Kind: product ruling. The #2566 session runs device rows DV-DEF1 (a synthetic `.rtb` with deflated assets restores natively, bytes equal) and DV-DEF2 (a damaged deflated asset shows the existing damaged-restore text and gets no final name) on a leased Note 9 with synthetic data before it hands the PR to lane A. DV-DEF3 (inflate throughput, a soft bar) joins the F5 (#2507) device rows.
