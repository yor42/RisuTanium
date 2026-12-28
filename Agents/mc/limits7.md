# Reading PDFs and images (L15 of #3057): rulings (ticket session limits7, 2026-12-28)

Source: maintainer answers through AskUserQuestion, 2026-12-28: one round of three questions (MC-17300 to MC-17302) and, before part 2, one of two questions (MC-17303). MC block 17300 to 17309; 17304 to 17309 are unused so far. They fill in what MC-17082 left open; that ruling stays as it is. The facts behind the questions are in `Agents/stages/3057/SIZING-L15.md`.

### MC-17300 — Scanned PDFs: a model that can see images gets the pages as pictures, 2026-12-28

Kind: product ruling

- Answer: "Show pages as pictures (Recommended)". The option said: a few pages at a time, more tokens than text, in the second PR together with images; until then the assistant says that the PDF has no text.
- Not chosen: only saying that it has no text; building it later.

### MC-17301 — Images with a model that cannot see them: say so plainly, 2026-12-28

Kind: product ruling

- Answer: "Say so plainly (Recommended)". The assistant is told the file name, type and size, and that this model cannot see images.
- Not chosen: a description written by another model, with extra requests and a setting.

### MC-17302 — In-app workspaces keep PDFs and images as text, 2026-12-28

Kind: product ruling

- Answer: "Keep them as text (Recommended)". From a PDF only its text is kept, not the original file. An image is stored coded as text and takes a third more space. The saved format stays the same; 0.1.3 to 0.1.6 keep the data whole and show such an image as a long block of characters.
- Not chosen: storing the real files (a format change with a migration); folders only for now.
- Amends MC-3372 (binary files are refused on import) for PDFs and images.

### MC-17303 — A picture the assistant opened is sent only in that reply, 2026-12-28

Kind: product ruling

- Answer: "Only in that reply (Recommended)". The picture is sent while the assistant works on that reply. Later messages carry only a line with the file name and size; for another look the assistant opens the file again.
- Not chosen: sending it with every later message, which costs tokens each time and keeps the picture in the stored tool results.
- In the same round the maintainer approved the start of part 2 (images and scanned pages in real folders), as MC-3621 asks: "Yes, start part 2 (Recommended)".
