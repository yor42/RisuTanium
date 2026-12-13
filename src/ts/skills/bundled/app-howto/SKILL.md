---
name: app-howto
description: 'Where settings live and how backups work (.bin/.rtb, restore). Not for authoring characters, lorebooks, scripts or CBS.'
---
# App how-to

## Where settings live

Settings has two screens. The classic one lists these pages, among others: "Chat Bot", "Connections", "Persona", "Other Bots", "Display & Audio", "Language", "Accessibility", "Modules", "Plugin", "Backup & Files", "Hotkey", "Statistics" and "Advanced Settings". A switch named "New Settings screen (preview)" turns on the new screen, which takes effect the next time Settings opens. Its pages are "Models & presets", "Connections", "Chat features", "Display & reading", "Input & accessibility", "Language", "Personas", "Extensions", "Backup & Files", "Shortcuts", "Statistics" and "Advanced".

A character's own settings have a "Lorebook" tab and a "Scripts" tab (regex scripts and trigger scripts); a group has no Scripts tab.

## Backups

The classic "Backup & Files" page has these buttons, among others:

- "Save Backup Locally", which asks "Save a backup?" first.
- "Save RisuTanium Backup (.rtb)".
- "Save Partial Backup Locally (Excluding Character Assets)": it asks further confirmations. It saves the database, profile images, user and persona icons, backgrounds, and folder and preset images. Emotion images, additional character assets, voice files and other media are not saved.
- "Load Backup Locally" and "Load Internal Backup".

The new screen's "Backup & Files" page has "Make a backup" with a format and a scope. The formats are ".rtb (recommended)", which only RisuTanium can restore, and ".bin (works with RisuAI)", which upstream RisuAI can restore; a .bin leaves out data only this app uses, and the app shows what before anything is saved. The scope depends on the format: a .bin offers "Full backup" and "Without character assets"; a .rtb offers "Full backup" and "Settings only". "Settings only" saves settings, bot presets, memory presets and interface preferences, not API keys, connections, chats or characters. "Encrypt with a password" is available for a .rtb only; a forgotten password cannot be recovered. "Restore from a backup file" takes a .bin or .rtb file and replaces the matching data in this app.

Loading a backup asks for confirmation more than once, because all current data is lost.
